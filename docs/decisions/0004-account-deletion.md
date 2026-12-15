# 0004 Account deletion and public legal pages

## Context

Apple (App Store Review 5.1.1(v)) and Google Play require apps that create
accounts to let users delete them from inside the app, and Google Play also
asks for a web page explaining how. Contract 12.6 says a worker's data is
deleted when the link ends or the account is deleted, but salary receipts are
kept two years. Salary records hang off the sponsor-worker link, and deleting
the users row would cascade through the link and remove them.

## Decision

- `DELETE /v1/account` (sponsor and worker, body `{ "confirm": true }`) ends
  every active link through the normal onLinkEnded handlers (locations, chat,
  screen sessions go), revokes pending invitations, deletes sessions, push
  tokens, sign-in methods and codes, and wipes name, email and username.
- The users row stays with `deleted_at` set, so salary records keep their link
  until the two-year purge, and the consent log stays intact. Deleted users
  cannot sign in, are hidden from the admin app and their email can sign up
  again. Admins are not deleted this way.
- Settings in the sponsor and worker apps has "Delete account" with a
  confirmation, plus links to the privacy policy and terms.
- The API serves `/legal/privacy`, `/legal/terms` and `/legal/delete-account`
  (Arabic, `?lang=en` for English). Operator name and contact come from
  `LEGAL_OPERATOR` and `SUPPORT_EMAIL`. The texts are drafts: the client owns
  them (contract 4.6) and approves them before release.
