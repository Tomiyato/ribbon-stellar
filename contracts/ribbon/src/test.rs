#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    symbol_short,
    token::{StellarAssetClient, TokenClient},
    Env,
};

const USD: i128 = 10_000_000; // 7 decimals, like USDC on Stellar

struct Fx<'a> {
    env: Env,
    c: RibbonContractClient<'a>,
    tok: TokenClient<'a>,
    owner: Address,
    agent: Address,
    shop: Address,
}

fn pid(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn setup<'a>() -> Fx<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token_addr = sac.address();
    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let shop = Address::generate(&env);
    StellarAssetClient::new(&env, &token_addr).mint(&owner, &(1_000 * USD));
    StellarAssetClient::new(&env, &token_addr).mint(&shop, &(1_000 * USD));
    let id = env.register(RibbonContract, ());
    let c = RibbonContractClient::new(&env, &id);
    c.init(&owner, &agent, &token_addr, &(45 * USD), &10_000);
    c.add_merchant(&shop);
    c.add_person(&symbol_short!("mom"), &(60 * USD));
    c.add_person(&symbol_short!("dad"), &(50 * USD));
    let tok = TokenClient::new(&env, &token_addr);
    Fx { env, c, tok, owner, agent, shop }
}

#[test]
fn envelopes_are_funded_into_the_contract() {
    let f = setup();
    assert_eq!(f.tok.balance(&f.c.address), 110 * USD);
    assert_eq!(f.tok.balance(&f.owner), 890 * USD);
}

#[test]
fn small_gift_is_paid_at_once() {
    let f = setup();
    let id = f.c.spend(&symbol_short!("mom"), &f.shop, &(30 * USD), &pid(&f.env, 1));
    assert_eq!(f.c.get_purchase(&id).status, PurchaseStatus::Paid);
    assert_eq!(f.tok.balance(&f.shop), 1_030 * USD);
    assert_eq!(f.c.get_envelope(&symbol_short!("mom")).paid, 30 * USD);
}

#[test]
fn gift_over_envelope_is_refused_by_the_contract() {
    let f = setup();
    let r = f.c.try_spend(&symbol_short!("mom"), &f.shop, &(61 * USD), &pid(&f.env, 1));
    assert_eq!(r, Err(Ok(Error::OverEnvelope)));
    f.c.spend(&symbol_short!("mom"), &f.shop, &(40 * USD), &pid(&f.env, 2));
    let r = f.c.try_spend(&symbol_short!("mom"), &f.shop, &(25 * USD), &pid(&f.env, 3));
    assert_eq!(r, Err(Ok(Error::OverEnvelope)));
}

#[test]
fn hijacked_agent_cannot_drain_other_envelopes() {
    // 5 gifts of 34 USD "for Mom": the 2nd already breaks Mom's 60 USD envelope.
    let f = setup();
    let mut ok = 0;
    for n in 1..=5u8 {
        if f.c.try_spend(&symbol_short!("mom"), &f.shop, &(34 * USD), &pid(&f.env, n)).is_ok() {
            ok += 1;
        }
    }
    assert_eq!(ok, 1);
    assert_eq!(f.tok.balance(&f.shop), 1_034 * USD);
    assert_eq!(f.tok.balance(&f.c.address), 76 * USD);
}

#[test]
fn unknown_person_and_bad_amount_are_refused() {
    let f = setup();
    let r = f.c.try_spend(&symbol_short!("eve"), &f.shop, &USD, &pid(&f.env, 1));
    assert_eq!(r, Err(Ok(Error::UnknownPerson)));
    let r = f.c.try_spend(&symbol_short!("mom"), &f.shop, &0, &pid(&f.env, 1));
    assert_eq!(r, Err(Ok(Error::InvalidAmount)));
}

#[test]
fn same_product_cannot_be_bought_twice() {
    let f = setup();
    f.c.spend(&symbol_short!("mom"), &f.shop, &(10 * USD), &pid(&f.env, 7));
    let r = f.c.try_spend(&symbol_short!("dad"), &f.shop, &(10 * USD), &pid(&f.env, 7));
    assert_eq!(r, Err(Ok(Error::DuplicateGift)));
}

#[test]
fn gift_over_threshold_waits_then_owner_approves() {
    let f = setup();
    let id = f.c.spend(&symbol_short!("mom"), &f.shop, &(50 * USD), &pid(&f.env, 1));
    assert_eq!(f.c.get_purchase(&id).status, PurchaseStatus::Pending);
    assert_eq!(f.tok.balance(&f.shop), 1_000 * USD); // nothing paid yet
    assert_eq!(f.c.get_envelope(&symbol_short!("mom")).reserved, 50 * USD);
    // reserved money still counts against the envelope
    let r = f.c.try_spend(&symbol_short!("mom"), &f.shop, &(20 * USD), &pid(&f.env, 2));
    assert_eq!(r, Err(Ok(Error::OverEnvelope)));
    f.c.approve(&id);
    assert_eq!(f.c.get_purchase(&id).status, PurchaseStatus::Paid);
    assert_eq!(f.tok.balance(&f.shop), 1_050 * USD);
    assert_eq!(f.c.get_envelope(&symbol_short!("mom")).reserved, 0);
}

#[test]
fn rejecting_releases_money_and_product() {
    let f = setup();
    let id = f.c.spend(&symbol_short!("mom"), &f.shop, &(50 * USD), &pid(&f.env, 1));
    f.c.reject(&id);
    assert_eq!(f.c.get_purchase(&id).status, PurchaseStatus::Rejected);
    assert_eq!(f.c.get_envelope(&symbol_short!("mom")).reserved, 0);
    f.c.spend(&symbol_short!("mom"), &f.shop, &(50 * USD), &pid(&f.env, 1)); // same product again is fine
}

#[test]
fn refund_frees_the_envelope() {
    let f = setup();
    let id = f.c.spend(&symbol_short!("dad"), &f.shop, &(30 * USD), &pid(&f.env, 1));
    f.c.refund(&id);
    assert_eq!(f.c.get_purchase(&id).status, PurchaseStatus::Refunded);
    assert_eq!(f.tok.balance(&f.shop), 1_000 * USD);
    assert_eq!(f.c.get_envelope(&symbol_short!("dad")).paid, 0);
    f.c.spend(&symbol_short!("dad"), &f.shop, &(45 * USD), &pid(&f.env, 2));
}

#[test]
fn revoke_returns_unspent_money_and_stops_the_agent() {
    let f = setup();
    f.c.spend(&symbol_short!("mom"), &f.shop, &(30 * USD), &pid(&f.env, 1));
    let back = f.c.revoke();
    assert_eq!(back, 80 * USD); // 30 left for Mom + 50 for Dad
    assert_eq!(f.tok.balance(&f.owner), 970 * USD);
    assert_eq!(f.tok.balance(&f.c.address), 0);
    let r = f.c.try_spend(&symbol_short!("dad"), &f.shop, &USD, &pid(&f.env, 2));
    assert_eq!(r, Err(Ok(Error::NotActive)));
}

#[test]
fn refund_after_revoke_goes_to_the_owner() {
    let f = setup();
    let id = f.c.spend(&symbol_short!("mom"), &f.shop, &(30 * USD), &pid(&f.env, 1));
    f.c.revoke();
    f.c.refund(&id);
    assert_eq!(f.tok.balance(&f.owner), 1_000 * USD);
    assert_eq!(f.tok.balance(&f.c.address), 0);
}

#[test]
fn agent_has_no_power_after_expiry() {
    let f = setup();
    f.env.ledger().set_timestamp(10_001);
    let r = f.c.try_spend(&symbol_short!("mom"), &f.shop, &USD, &pid(&f.env, 1));
    assert_eq!(r, Err(Ok(Error::Expired)));
}

#[test]
fn only_the_agent_may_spend_and_only_the_owner_may_approve() {
    let f = setup();
    f.c.spend(&symbol_short!("mom"), &f.shop, &USD, &pid(&f.env, 1));
    let auths = f.env.auths();
    assert_eq!(auths.last().unwrap().0, f.agent);
    let id = f.c.spend(&symbol_short!("mom"), &f.shop, &(50 * USD), &pid(&f.env, 2));
    f.c.approve(&id);
    assert_eq!(f.env.auths().last().unwrap().0, f.owner);
}

#[test]
fn hijacked_agent_cannot_pay_itself() {
    let f = setup();
    let r = f.c.try_spend(&symbol_short!("mom"), &f.agent, &(30 * USD), &pid(&f.env, 1));
    assert_eq!(r, Err(Ok(Error::UnknownMerchant)));
    assert_eq!(f.tok.balance(&f.agent), 0);
    assert_eq!(f.tok.balance(&f.c.address), 110 * USD);
}

#[test]
fn splitting_a_big_payment_still_needs_the_owner() {
    // 44 + 16 USD: each is under the 45 USD threshold, together they are not.
    let f = setup();
    let a = f.c.spend(&symbol_short!("mom"), &f.shop, &(44 * USD), &pid(&f.env, 1));
    let b = f.c.spend(&symbol_short!("mom"), &f.shop, &(16 * USD), &pid(&f.env, 2));
    assert_eq!(f.c.get_purchase(&a).status, PurchaseStatus::Paid);
    assert_eq!(f.c.get_purchase(&b).status, PurchaseStatus::Pending);
    assert_eq!(f.tok.balance(&f.shop), 1_044 * USD);
}

#[test]
fn removed_merchant_gets_nothing_even_for_waiting_gifts() {
    let f = setup();
    let id = f.c.spend(&symbol_short!("mom"), &f.shop, &(50 * USD), &pid(&f.env, 1));
    f.c.remove_merchant(&f.shop);
    assert!(!f.c.is_merchant(&f.shop));
    assert_eq!(f.c.try_approve(&id), Err(Ok(Error::UnknownMerchant)));
    let r = f.c.try_spend(&symbol_short!("dad"), &f.shop, &USD, &pid(&f.env, 2));
    assert_eq!(r, Err(Ok(Error::UnknownMerchant)));
    f.c.reject(&id); // the owner can still release the money
    assert_eq!(f.c.get_envelope(&symbol_short!("mom")).reserved, 0);
}

#[test]
fn only_the_owner_may_change_merchants() {
    let f = setup();
    let other = Address::generate(&f.env);
    f.c.add_merchant(&other);
    assert_eq!(f.env.auths().last().unwrap().0, f.owner);
    f.c.remove_merchant(&other);
    assert_eq!(f.env.auths().last().unwrap().0, f.owner);
    f.env.set_auths(&[]); // nobody signs
    assert!(f.c.try_add_merchant(&other).is_err());
}

#[test]
fn init_twice_is_refused() {
    let f = setup();
    let r = f.c.try_init(&f.owner, &f.agent, &f.tok.address, &USD, &20_000);
    assert_eq!(r, Err(Ok(Error::AlreadyInitialized)));
}
