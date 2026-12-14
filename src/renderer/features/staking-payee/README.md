# Staking payee (Staking page)

> Part of the [Feature Map](../README.md) — Last reviewed: 2026-12-14

## Overview

Changes where the rewards of an existing stake go, from the Staking page: back into the stake, or to an account. The
dashboard asks the same question through its own flow, [`staking-payee-flow`](../staking-payee-flow/README.md).

## Who can use it / when it applies

Opened from the actions of the accounts ticked on the Staking page, on the network selected there. One ticked account
opens the single-account form; several open the multishard form, which applies one destination to all of them and
produces one transaction per account.

## States / scenarios

| State        | When it appears                        | What the user sees                                                                 |
| ------------ | -------------------------------------- | ---------------------------------------------------------------------------------- |
| Form         | The flow opens                         | Rewards destination and the fee; the single-account form adds route and draft mode |
| Invalid      | Submitted without a valid address      | A red payout field with "Please enter correct address"                             |
| Confirmation | The form is submitted                  | Destination and fee, with **Add to basket** for wallets the basket can sign for    |
| Signing      | Confirmed                              | The shared signing step, then submission progress and the result                   |
| Basket       | **Add to basket** pressed              | A short success toast; nothing goes on chain                                       |
| Draft        | Draft mode is on (single-account form) | The call is saved for someone else to sign                                         |

### Payout account

"Transferable rewards" opens a field that suggests the user's own accounts that exist on the network and can sign. It
does not offer address book contacts, but any other address can be typed or pasted.

The search matches what a row shows: the resolved account name and the address with the network's prefix. The stored key
name and the wallet name are not on screen and are not matched. In the multishard form a vault shard is shown by its
short address instead of a name, so it is found by address only.

## Related

- [`staking-payee-flow`](../staking-payee-flow/README.md) — the same change from a dashboard position.
- [`staking-bond-nominate`](../staking-bond-nominate/README.md) — sets the first destination when a stake is created.
- [`drafts`](../drafts/README.md), [`signing-path`](../signing-path/README.md) — draft mode and the signing route.
