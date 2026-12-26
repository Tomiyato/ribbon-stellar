#![no_std]
//! Ribbon: per-person spending envelopes for an AI shopping agent, enforced on-chain.
//!
//! The owner funds the contract with a token (USDC on Stellar) and splits the money into
//! envelopes, one per person on a gift list. A separate `agent` key may only call `spend`.
//! The contract itself refuses anything outside the envelopes and pays only merchants the owner
//! allowed, so a hijacked or buggy agent cannot overspend or send the money to itself.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN, Env,
    Symbol, Vec,
};

const DAY: u32 = 17_280; // ledgers per day (5 s per ledger)
const BUMP_THRESHOLD: u32 = 30 * DAY;
const BUMP_TO: u32 = 60 * DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    NotActive = 3,
    Expired = 4,
    UnknownPerson = 5,
    PersonExists = 6,
    InvalidAmount = 7,
    OverEnvelope = 8,
    DuplicateGift = 9,
    UnknownPurchase = 10,
    WrongStatus = 11,
    InvalidExpiry = 12,
    UnknownMerchant = 13,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ListStatus {
    Active,
    Revoked,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub owner: Address,
    pub agent: Address,
    pub token: Address,
    /// Once a person's gifts add up to more than this, the next one waits for the owner's yes
    /// (in token base units). Counting the total stops an agent from splitting one big payment.
    pub ask_over: i128,
    /// Unix time after which the agent has no spending power.
    pub expires_at: u64,
    pub status: ListStatus,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Envelope {
    pub limit: i128,
    /// Money already paid out for this person (refunds reduce it).
    pub paid: i128,
    /// Money reserved by gifts waiting for the owner's approval.
    pub reserved: i128,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PurchaseStatus {
    Pending,
    Paid,
    Rejected,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Purchase {
    pub person: Symbol,
    pub merchant: Address,
    pub amount: i128,
    /// Hash of the product id, so the same gift cannot be bought twice for the list.
    pub product: BytesN<32>,
    pub status: PurchaseStatus,
}

#[contractevent]
pub struct PersonAdded {
    #[topic]
    pub person: Symbol,
    pub limit: i128,
}

#[contractevent]
pub struct MerchantSet {
    #[topic]
    pub merchant: Address,
    pub allowed: bool,
}

#[contractevent]
pub struct Spent {
    #[topic]
    pub person: Symbol,
    pub id: u32,
    pub amount: i128,
    pub pending: bool,
}

#[contractevent]
pub struct Approved {
    #[topic]
    pub person: Symbol,
    pub id: u32,
}

#[contractevent]
pub struct Rejected {
    #[topic]
    pub person: Symbol,
    pub id: u32,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub person: Symbol,
    pub id: u32,
}

#[contractevent]
pub struct Revoked {
    pub returned: i128,
}

#[contracttype]
enum Key {
    Config,
    People,
    Count,
    Envelope(Symbol),
    Purchase(u32),
    Product(BytesN<32>),
    Merchant(Address),
}

fn config(env: &Env) -> Result<Config, Error> {
    env.storage().instance().get(&Key::Config).ok_or(Error::NotInitialized)
}

fn save_config(env: &Env, c: &Config) {
    env.storage().instance().set(&Key::Config, c);
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);
}

fn envelope(env: &Env, p: &Symbol) -> Result<Envelope, Error> {
    env.storage().persistent().get(&Key::Envelope(p.clone())).ok_or(Error::UnknownPerson)
}

fn save_envelope(env: &Env, p: &Symbol, e: &Envelope) {
    let k = Key::Envelope(p.clone());
    env.storage().persistent().set(&k, e);
    env.storage().persistent().extend_ttl(&k, BUMP_THRESHOLD, BUMP_TO);
}

fn purchase(env: &Env, id: u32) -> Result<Purchase, Error> {
    env.storage().persistent().get(&Key::Purchase(id)).ok_or(Error::UnknownPurchase)
}

fn save_purchase(env: &Env, id: u32, p: &Purchase) {
    let k = Key::Purchase(id);
    env.storage().persistent().set(&k, p);
    env.storage().persistent().extend_ttl(&k, BUMP_THRESHOLD, BUMP_TO);
}

fn set_product_taken(env: &Env, product: &BytesN<32>, taken: bool) {
    let k = Key::Product(product.clone());
    if taken {
        env.storage().persistent().set(&k, &true);
        env.storage().persistent().extend_ttl(&k, BUMP_THRESHOLD, BUMP_TO);
    } else {
        env.storage().persistent().remove(&k);
    }
}

fn require_merchant(env: &Env, merchant: &Address) -> Result<(), Error> {
    if env.storage().persistent().has(&Key::Merchant(merchant.clone())) {
        Ok(())
    } else {
        Err(Error::UnknownMerchant)
    }
}

fn people(env: &Env) -> Vec<Symbol> {
    env.storage().persistent().get(&Key::People).unwrap_or(Vec::new(env))
}

/// The agent may act only while the list is active and not expired.
fn require_spending_power(env: &Env, c: &Config) -> Result<(), Error> {
    if c.status != ListStatus::Active {
        return Err(Error::NotActive);
    }
    if env.ledger().timestamp() > c.expires_at {
        return Err(Error::Expired);
    }
    Ok(())
}

#[contract]
pub struct RibbonContract;

#[contractimpl]
impl RibbonContract {
    /// Create the gift list. `owner` holds the money, `agent` is the AI's key.
    pub fn init(
        env: Env,
        owner: Address,
        agent: Address,
        token: Address,
        ask_over: i128,
        expires_at: u64,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&Key::Config) {
            return Err(Error::AlreadyInitialized);
        }
        owner.require_auth();
        if ask_over < 0 || expires_at <= env.ledger().timestamp() {
            return Err(Error::InvalidExpiry);
        }
        save_config(
            &env,
            &Config { owner, agent, token, ask_over, expires_at, status: ListStatus::Active },
        );
        env.storage().instance().set(&Key::Count, &0u32);
        Ok(())
    }

    /// Owner adds a person with an envelope. The envelope amount moves into the contract now.
    pub fn add_person(env: Env, person: Symbol, limit: i128) -> Result<(), Error> {
        let c = config(&env)?;
        c.owner.require_auth();
        if c.status != ListStatus::Active {
            return Err(Error::NotActive);
        }
        if limit <= 0 {
            return Err(Error::InvalidAmount);
        }
        if env.storage().persistent().has(&Key::Envelope(person.clone())) {
            return Err(Error::PersonExists);
        }
        token::Client::new(&env, &c.token).transfer(&c.owner, &env.current_contract_address(), &limit);
        save_envelope(&env, &person, &Envelope { limit, paid: 0, reserved: 0 });
        let mut list = people(&env);
        list.push_back(person.clone());
        env.storage().persistent().set(&Key::People, &list);
        env.storage().persistent().extend_ttl(&Key::People, BUMP_THRESHOLD, BUMP_TO);
        PersonAdded { person, limit }.publish(&env);
        Ok(())
    }

    /// Owner allows a merchant to be paid. The agent cannot pay any other address.
    pub fn add_merchant(env: Env, merchant: Address) -> Result<(), Error> {
        config(&env)?.owner.require_auth();
        let k = Key::Merchant(merchant.clone());
        env.storage().persistent().set(&k, &true);
        env.storage().persistent().extend_ttl(&k, BUMP_THRESHOLD, BUMP_TO);
        MerchantSet { merchant, allowed: true }.publish(&env);
        Ok(())
    }

    /// Owner stops all further payments to a merchant, including gifts still waiting for approval.
    pub fn remove_merchant(env: Env, merchant: Address) -> Result<(), Error> {
        config(&env)?.owner.require_auth();
        require_merchant(&env, &merchant)?;
        env.storage().persistent().remove(&Key::Merchant(merchant.clone()));
        MerchantSet { merchant, allowed: false }.publish(&env);
        Ok(())
    }

    /// The agent proposes a gift. Returns the purchase id.
    /// A gift that takes the person's total over `ask_over` is only reserved and waits for `approve`.
    pub fn spend(
        env: Env,
        person: Symbol,
        merchant: Address,
        amount: i128,
        product: BytesN<32>,
    ) -> Result<u32, Error> {
        let c = config(&env)?;
        c.agent.require_auth();
        require_spending_power(&env, &c)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        require_merchant(&env, &merchant)?;
        let mut e = envelope(&env, &person)?;
        if env.storage().persistent().has(&Key::Product(product.clone())) {
            return Err(Error::DuplicateGift);
        }
        let total = e.paid + e.reserved + amount;
        if total > e.limit {
            return Err(Error::OverEnvelope);
        }

        let id: u32 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::Count, &id);
        set_product_taken(&env, &product, true);

        let status = if total > c.ask_over {
            e.reserved += amount;
            PurchaseStatus::Pending
        } else {
            e.paid += amount;
            token::Client::new(&env, &c.token).transfer(&env.current_contract_address(), &merchant, &amount);
            PurchaseStatus::Paid
        };
        save_envelope(&env, &person, &e);
        save_purchase(&env, id, &Purchase { person: person.clone(), merchant, amount, product, status });
        Spent { person, id, amount, pending: status == PurchaseStatus::Pending }.publish(&env);
        Ok(id)
    }

    /// Owner says yes to a waiting gift: the money is paid out.
    pub fn approve(env: Env, id: u32) -> Result<(), Error> {
        let c = config(&env)?;
        c.owner.require_auth();
        require_spending_power(&env, &c)?;
        let mut p = purchase(&env, id)?;
        if p.status != PurchaseStatus::Pending {
            return Err(Error::WrongStatus);
        }
        require_merchant(&env, &p.merchant)?;
        let mut e = envelope(&env, &p.person)?;
        e.reserved -= p.amount;
        e.paid += p.amount;
        token::Client::new(&env, &c.token).transfer(&env.current_contract_address(), &p.merchant, &p.amount);
        p.status = PurchaseStatus::Paid;
        save_envelope(&env, &p.person, &e);
        save_purchase(&env, id, &p);
        Approved { person: p.person, id }.publish(&env);
        Ok(())
    }

    /// Owner says no to a waiting gift: the reservation is released.
    pub fn reject(env: Env, id: u32) -> Result<(), Error> {
        let c = config(&env)?;
        c.owner.require_auth();
        let mut p = purchase(&env, id)?;
        if p.status != PurchaseStatus::Pending {
            return Err(Error::WrongStatus);
        }
        let mut e = envelope(&env, &p.person)?;
        e.reserved = (e.reserved - p.amount).max(0); // revoke already zeroed reservations
        p.status = PurchaseStatus::Rejected;
        set_product_taken(&env, &p.product, false);
        save_envelope(&env, &p.person, &e);
        save_purchase(&env, id, &p);
        Rejected { person: p.person, id }.publish(&env);
        Ok(())
    }

    /// The merchant returns a paid gift. The money goes back into that person's envelope
    /// (or straight to the owner if the list was already revoked).
    pub fn refund(env: Env, id: u32) -> Result<(), Error> {
        let c = config(&env)?;
        let mut p = purchase(&env, id)?;
        p.merchant.require_auth();
        if p.status != PurchaseStatus::Paid {
            return Err(Error::WrongStatus);
        }
        let to = if c.status == ListStatus::Active { env.current_contract_address() } else { c.owner.clone() };
        token::Client::new(&env, &c.token).transfer(&p.merchant, &to, &p.amount);
        let mut e = envelope(&env, &p.person)?;
        e.paid -= p.amount;
        if c.status == ListStatus::Revoked {
            e.limit -= p.amount; // money already left the contract; shrink the envelope to match
        }
        p.status = PurchaseStatus::Refunded;
        set_product_taken(&env, &p.product, false);
        save_envelope(&env, &p.person, &e);
        save_purchase(&env, id, &p);
        Refunded { person: p.person, id }.publish(&env);
        Ok(())
    }

    /// Owner pulls the plug: the agent loses all power and the unspent money returns.
    pub fn revoke(env: Env) -> Result<i128, Error> {
        let mut c = config(&env)?;
        c.owner.require_auth();
        if c.status != ListStatus::Active {
            return Err(Error::NotActive);
        }
        let mut back: i128 = 0;
        for person in people(&env).iter() {
            let mut e = envelope(&env, &person)?;
            back += e.limit - e.paid;
            e.limit = e.paid; // what is left to refund later is tracked by `paid`
            e.reserved = 0;
            save_envelope(&env, &person, &e);
        }
        c.status = ListStatus::Revoked;
        save_config(&env, &c);
        if back > 0 {
            token::Client::new(&env, &c.token).transfer(&env.current_contract_address(), &c.owner, &back);
        }
        Revoked { returned: back }.publish(&env);
        Ok(back)
    }

    pub fn get_config(env: Env) -> Result<Config, Error> {
        config(&env)
    }

    pub fn get_envelope(env: Env, person: Symbol) -> Result<Envelope, Error> {
        envelope(&env, &person)
    }

    pub fn get_purchase(env: Env, id: u32) -> Result<Purchase, Error> {
        purchase(&env, id)
    }

    pub fn get_people(env: Env) -> Vec<Symbol> {
        people(&env)
    }

    pub fn is_merchant(env: Env, merchant: Address) -> bool {
        require_merchant(&env, &merchant).is_ok()
    }

    pub fn purchase_count(env: Env) -> u32 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
    }
}

mod test;
