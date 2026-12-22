# Contacts

> Part of the [Feature Map](../README.md) — Last reviewed: 2026-12-14

## Overview

The Contacts feature powers the address book page: creating, editing and importing the user's own contacts, filtering
the list, and connecting to an external (backend) address book whose contacts are shown alongside local ones.

## States / scenarios

| Scenario           | Rule                                                                                                                                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create / edit      | Name and address are required; the address must be valid and not already saved; the name must be unique (case-insensitive). While editing, keeping the contact's current name is allowed.                                                                      |
| Import from file   | Each entry needs a name (up to 256 characters) and a valid address. Duplicates inside the file are resolved one group at a time; entries clashing with existing contacts ask to replace or keep the current one.                                               |
| Source tabs        | "My contacts" is always available. "External source" appears when an address book backend is configured and signed in. If the user has no local contacts, the external tab opens by default. Signing out or clearing the backend URL returns to "My contacts". |
| Backend connection | A connection card and sync badge show the backend status; when the session expires or the backend is unreachable, a health overlay offers to reconnect.                                                                                                        |

## Name normalisation

Contact names are normalised before they are saved, compared or imported: Unicode format and default-ignorable
characters are removed (zero-width spaces, direction marks and overrides, tag characters, fillers, variation selectors
and the like), control and line/paragraph separator characters are replaced with spaces, surrounding whitespace is
trimmed, and the text is normalised to a single Unicode form. A name that is empty after normalisation is rejected.

Some of these characters choose how the text next to them is drawn, so they stay: a zero-width joiner or non-joiner in
the places listed below, the selector that turns an emoji into its text or colour form, the selector inside a keycap,
and the variation selector directly after a CJK ideograph.

The rule is kept short, so a few rare names do change visibly: an emoji flag built from tag characters becomes its base
flag, visible format signs such as the Arabic number signs are removed, and so are the standardised variants of CJK
ideographs, Mongolian variation selectors, non-joiners in joining scripts other than Arabic and a joiner after the last
Arabic letter of a word.

Uniqueness checks are broader than normalisation: names that differ only in letter case, in the kind or number of spaces
between words, or in any format character, including the ones that stay, count as the same name. The saved and shown
name is not affected by this. Search ignores format characters in the same way.

A zero-width joiner or non-joiner stays only in four places, and is removed everywhere else, for example between Latin
or Cyrillic letters, digits or CJK ideographs:

- after a virama, where it chooses the form of an Indic conjunct;
- a non-joiner between two Arabic-script letters that would otherwise connect, as in Persian compound words;
- a joiner between two emoji, where it builds a single emoji such as a family or a profession;
- a joiner between the Bengali or Kannada letter ra and the virama after it, where it chooses the form of the cluster.

## Related

- [`recipient-verification`](../../aggregates/recipient-verification/README.md) — unknown-recipient warnings based on
  the address book.
- [`send-to-contact`](../send-to-contact) — transfer flow launched from the contacts page.
