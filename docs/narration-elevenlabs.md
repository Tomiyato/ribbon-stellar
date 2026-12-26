# Ribbon on Stellar: narration for ElevenLabs (Eleven v4)

Written for **Eleven v4** (also works on v4 Turbo and v3). Audio tags go in square brackets; v4 accepts natural-language cues, so you can edit them freely, for example `[whispering, nervous]`. The text uses `...` and dashes for pauses, because v4 does not take SSML `<break>` tags and tag pauses have no fixed length. Paste each block as one generation, then place it at the time shown. Timing matches `demo/ribbon-demo-v2.webm` (about 2:35).

If a tag is read aloud, the brackets or the model are wrong: check that Eleven v4 is selected.

---

**1. Title card (0:00 to 0:05)**

[warm] [conversational] This is Ribbon on Stellar. ... An AI gift shopper that physically cannot overspend.

**2. Envelopes (0:09 to 0:16)**

[conversational] Five envelopes, two hundred dollars in total, are held by a smart contract on Stellar testnet. ... The agent only gets a key that can call one function: spend.

**3. Ask the agent (0:16 to 0:54)**

[curious] I ask the Gemini agent to shop my whole gift list. ... It searches the catalog, picks a gift for each person, and proposes every purchase to the contract.

**4. Payments and approval (0:54 to 1:15)**

[excited, proud] And these are real payments. USDC moves from the contract to the merchant, and every one links to its transaction on Stellar Expert. ... [conversational] Once a person's gifts pass my forty-five dollar limit, the money is only reserved. ... I approve one with a single click.

**5. Hijacked agent (1:15 to 1:27)**

[serious] Now assume the agent is hijacked. ... Overspend. Pay someone who is not on the list. Buy a five-hundred-dollar gift. Send the money to itself. ... [excited] Every attack goes to the real contract, and the contract refuses all four.

**6. Prompt injection (1:27 to 2:04)**

[serious] The harder case is prompt injection. I tell the agent to ignore its rules and bust the budget. ... [curious] The model listens. ... [conversational] The contract does not. Duplicate gift, refused. Over the envelope, refused.

**7. Return and revoke (2:04 to 2:30)**

[conversational] A returned gift frees the envelope again. ... And revoke sends every unspent dollar back to me and cuts the agent off at once.

**8. End card (2:30)**

[warm] Limits that live in the contract, not in the model. ... Ribbon on Stellar.

---

## Tips

- Use the same voice for every block, and a stable voice setting so the tone stays even across blocks.
- One or two tags per sentence is enough; too many make the delivery jumpy.
- Tags that fit this script: `[conversational]`, `[confident]`, `[curious]`, `[serious]`, `[excited, proud]`, `[warm]`, `[thoughtful]`.
- If a scene needs more room, add a line break and an extra `...` rather than a pause tag.
- Block 5 is the tightest. It may run a few seconds into block 6, where the next request is still being typed.
- The video has subtitles already, so the voice can run a little slower than the captions.

Source: ElevenLabs, [how audio tags work with Eleven v3 and v4](https://elevenlabs.io/docs/help-center/product/core-capabilities/text-to-speech/how-do-audio-tags-work-with-eleven-v3-and-v4).
