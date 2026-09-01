# @thebingofi/protocol

The wire contract between `apps/server` and its clients. **Types only** — no runtime code.

- `protocol.ts` — Socket.IO `ClientToServerEvents` / `ServerToClientEvents`, payloads, `Ack<T>`, HTTP response types and `ApiEnvelope<T>`.
- `views.ts` — redacted per-viewer shapes (`LobbyView`, `MatchView`, `RoomSummary`, …). The server builds them in `apps/server/src/realtime/views.ts`; an opponent's board never appears in any view.
- `plaza.ts` — `PlazaMessage`, `PlazaAttachment`.
- `leaderboard.ts`, `room.ts` — small shared unions/records.

The server instantiates `new Server<ClientToServerEvents, ServerToClientEvents>`, so any drift between handler behaviour and this contract is a compile error, not a runtime surprise. Consumers: `apps/server`, `apps/web`.
