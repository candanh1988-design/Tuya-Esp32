# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`private`, `rooms`, `devices`, `scenes`, `automations`, `channelLabels`) MUST strictly belong to `userId == request.auth.uid`.
2. Users MUST be signed in with a Google-verified email (`request.auth.token.email_verified == true`) for all reads and writes.
3. No user can read, list, create, update, or delete another user's workspace, PII (`private/info`), rooms, devices, scenes, automations, or channel labels.
4. Immutable ownership & identity fields (`ownerId`, `id`, `createdAt`/`serverCreatedAt`) MUST NEVER change on updates.
5. Server timestamp integrity: `createdAt`/`serverCreatedAt` MUST equal `request.time` on create; `updatedAt`/`serverUpdatedAt` MUST equal `request.time` on create and update.
6. All bounded strings and arrays (`dps.size() <= 32`, `actions.size() <= 20`, `days.size() <= 7`) prevent shadow-field injection and resource-exhaustion payloads.

## 2. "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on workspace**: `get(/users/uidA)` with `auth = null`.
2. **Cross-tenant read**: `get(/users/uidA/devices/dev1)` signed in as `uidB`.
3. **Cross-tenant PII read**: `get(/users/uidA/private/info)` signed in as `uidB`.
4. **Cross-tenant list scraping**: `list(/users/uidA/rooms)` signed in as `uidB`.
5. **Unverified email write**: `create(/users/uidA/rooms/r1)` with `email_verified: false`.
6. **Identity spoofing on create**: `create(/users/uidA/devices/d1)` with `{ ownerId: "uidB", ... }` while signed in as `uidA`.
7. **Shadow ghost-field injection**: `create(/users/uidA)` with extra `{ isAdmin: true }` field not in `hasOnly`.
8. **Ownership hijacking on update**: `update(/users/uidA/devices/d1)` changing `ownerId` from `uidA` to `uidB`.
9. **Client timestamp forgery**: `create(/users/uidA/rooms/r1)` with backdated `createdAt: Timestamp(2020-01-01)`.
10. **Path ID poisoning**: `create(/users/uidA/rooms/invalid..$id)` violating `isValidId(roomId)`.
11. **Unbounded array / oversized string DoW attack**: `create(/users/uidA/devices/d1)` with `name` of 5,000 chars or 50 `dps` entries.
12. **Blanket root collection query**: `list(/users)` signed in as `uidA` (disallowed; users can only access their own `/users/{userId}` document).
