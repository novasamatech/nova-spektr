# Reward destination

> Part of the [Feature Map](../README.md) — Last reviewed: 2026-12-14

## Overview

Changes where a stash's staking rewards are paid (`staking.setPayee`): back into the stake, or to an account the user
names. The stake and the nominations are not touched.

This is the Staking page's own form. The dashboard runs its own flows for the same calls
([`staking-payee-flow`](../staking-payee-flow/README.md)); this one stays in place for the page it was built for.

## Who can use it / when it applies

- Opened from the Staking page's actions for the selected accounts.
- Two shapes, chosen by how many accounts are selected: a **single account**, which may sign through a multisig or a
  proxy on its signing path, and a **multishard vault**, where the same operation is applied to several shards and each
  shard gets its own transaction.
- Draft mode and the signing-path picker exist in the single-account shape only.

## States / scenarios

| State        | When it appears                                       | What the user sees                                                                                             |
| ------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Form         | The flow opens                                        | The two destinations — restake, or an account address — the fee and, for a multisig, the signatory and deposit |
| Invalid      | Submitted without a valid payout address              | A red payout field with "Please enter correct address"                                                         |
| Confirmation | The form is submitted outside draft mode              | The chosen destination, the accounts, the fee and the multisig deposit                                         |
| Signing      | Sign is pressed on the confirmation                   | The wallet's signing screen — one payload per shard in the multishard shape                                    |
| Submitting   | Signed                                                | Submission progress, then the result; a multisig initiator is taken to the pending operation on close          |
| Basket       | The operation was added to the basket instead of sent | A short success message; nothing goes on chain                                                                 |
| Draft saved  | Draft mode was on when the form was submitted         | The call is stored for someone else to sign                                                                    |

In the multishard shape the confirmation holds one item per shard — that shard's own transaction and the account signing
it — and those are exactly the transactions sent to the signer. In the single-account shape a transaction that is still
being prepared when the confirmation opens replaces the one the confirmation holds as soon as it is ready.

### Payout account

"Transferable rewards" opens a field that suggests the user's own accounts that exist on the network and can sign. It
does not offer address book contacts, but any other address can be typed or pasted.

The search matches what a row shows: the resolved account name and the address with the network's prefix. The stored key
name and the wallet name are not on screen and are not matched. In the multishard form a vault shard is shown by its
short address instead of a name, so it is found by address only.

## Related

- [`operations`](../operations/README.md#what-gets-signed) — the shared confirm → sign → submit shell; the confirmation
  step hands to signing exactly the transaction it shows, and refuses a sign request while that call duplicates a
  pending multisig operation.
- [`staking-payee-flow`](../staking-payee-flow/README.md) — the same change from a dashboard position.
- [`staking-bond-nominate`](../staking-bond-nominate/README.md) — sets the first destination when a stake is created.
- [`signing-path`](../signing-path/README.md) — who can sign and by which route.
- [`drafts`](../drafts/README.md) — where an operation saved in draft mode goes.
- [`staking-basket`](../staking-basket/README.md) — how a queued operation is shown and signed later.
