<p align="center">
  <img src="web/public/mark.svg" width="64" height="64" alt="">
</p>

# Forma Studio

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache_2.0-325a91.svg)](LICENSE)
[![Verify](https://github.com/mxl123/forma-studio/actions/workflows/check.yml/badge.svg)](https://github.com/mxl123/forma-studio/actions/workflows/check.yml)

**English** · [简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Connect an AI client](#connect-an-ai-client) · [Deployment](#deployment)

Forma Studio is a self-hosted workspace for writing requirements, building interactive prototypes, and reviewing them together. Each saved version pairs the document with the exact screens and interactions it describes. An engineer can open an approved version in the browser or ask an AI client to read that same version over MCP.

**Dark mode · 48-second walkthrough** · [Covers and light mode](#gallery)

Watch the team turn a member invitation into a clickable prototype, discuss it on the artboard and approve the same version. Both videos have Chinese captions and no narration.

https://github.com/user-attachments/assets/6836e48d-8d3f-4a24-800a-fabd1538f790

<details>
<summary>Dark mode · 16-second vertical cut</summary>

https://github.com/user-attachments/assets/e1af788b-4e49-4d0b-83a6-ae86a66c179a

</details>

The interface and detailed guides are in Simplified Chinese. This guide includes the Chinese labels for the main controls.

## Quick start

Clone the repository and choose one of the two ways to run it locally.

```sh
git clone https://github.com/mxl123/forma-studio.git
cd forma-studio
```

### Docker Compose

Use Docker with BuildKit and Compose v2. The defaults bind the service to the host's loopback interface and store the database in a named volume.

```sh
docker compose up -d --build --wait
curl --fail http://127.0.0.1:7821/healthz
```

Open [Forma Studio](http://127.0.0.1:7821). To stop the service and keep the volume, run `docker compose down`.

### Build from source

Install Go 1.27.5 or a compatible newer version, a C compiler for SQLite, Make, and Node.js 24 with npm.

```sh
make build
./bin/forma
```

Visit [http://127.0.0.1:7821](http://127.0.0.1:7821). The Go executable embeds the web app. It stores accounts, projects, and images in `data/forma.db` by default. For LAN access, set `FORMA_ORIGIN=http://<LAN IP>:7821` (the launcher auto-detects the LAN IPv4); the server listens on that port across network interfaces and accepts private-network HTTP origins.

## Try an interaction

**Start in My Projects (我的项目).** Sign in to browse your own and shared projects in grid or list view. Press `/` to search the current filter. Click the Forma logo in a project to return here. Direct links still open the requested project or shared version.

**No account needed for the demo.** Open the sample card and click the play triangle. On the members screen, choose **邀请成员** (Invite member), select **可评论** (Can comment), then open **预览邀请** (Preview). Go back and change the permission. The preview updates without sending an invitation. Sample edits last until you reload.

Forma opens in dark mode. Use the moon button to switch to light mode or follow your system. Your browser remembers the choice. Artboards keep their own colors.

To try the dark screens below, download the [member invitation project](docs/examples/invitation-dark.json), sign in and select **新建项目 → 导入** (New project → Import).

![The dark workspace with invitation screens and an open review thread](docs/promo/workspace-dark.png)

**Place a layer.** In **原型** (Prototype), choose **设计** (Design) on the bottom toolbar. Press `T`, then click on the artboard and type. Press Enter to finish or Escape to cancel. Press `O` to preview the icons and drag one into place. On touchscreens, tap an icon and then tap the artboard. Right-click a layer for its actions or choose **画板操作** for the artboard menu.

![The icon picker next to a dark study room booking screen](docs/rooms-icons-dark.png)

**Organize the artboard.** Drag page or layer rows to reorder them. On touchscreens, hold a row before dragging. Right-click a layer to rename, lock, hide, duplicate or delete it. Drag across empty space to select several layers, or press `M` to start a selection over an object. Use the alignment controls, drag the selection together, or press `⌘/Ctrl+G` to group it. Add Shift to ungroup. Hold Alt or Option to select one member.

For a more involved example, sign in and choose **新建项目 → 交互示例** (New project → Interactive example). You can also [download the example JSON](docs/examples/interest-interactive.json) and import it as a private draft.

| Design a rule | Try it in Play |
| --- | --- |
| Make eight topics a group with a minimum of three and a maximum of five | Deselect a topic. The count changes and the save button becomes unavailable. |
| Show a layer only when the selection has changed | The discard action appears when you make a change. |
| Drag the lightning handle from Save to the plan screen | A valid submission opens the plan. Return to edit and discard a change to restore the last submission. |

![The Save button on the topic picker connects to the plan screen](docs/prototype-wire-dark.png)

Use **设计 → 交互** (Design → Interactions) to bind layers in bulk. Use **连线** (Connect) to drag to an artboard or a page in the sidebar. You can also pick the destination from a menu. **全屏** enters fullscreen. **适配画布** fits the canvas.

### Build an API-backed prototype

The [study room example](docs/rooms.md) uses two mobile screens for 13 states. Pick a time, change the group size, book a room, then try to book it again in another tab. The second tab keeps the draft when the service rejects the conflicting reservation.

<p>
  <img src="docs/rooms-find-dark.png" alt="Choose a two-hour slot for four people" width="260">
  <img src="docs/rooms-confirm-dark.png" alt="Review the room and time and enter a topic" width="260">
</p>

- Import [rooms.json](docs/examples/rooms.json) as a new private project. Under **设计 → 交互** (Design → Interactions), choose **预览状态** to inspect a state without sending a request. Configure transitions inline and open **交互逻辑** for variables, expressions, state machines and API mappings.
- Use the [local setup](docs/rooms.md#run-the-example) for live calls. The example ships a separate Go service with a persistent SQLite database. It has no connection to a university system.
- Each preview has private state. **From the beginning** resets that state. It cannot undo external writes. Projects use declarative expressions without custom scripts. Operators enable endpoints per project. Editors confirm requests in the browser. MCP can design and inspect the interactions. It cannot invoke the endpoints.

## Work as a team

1. **Write together.** In **需求文档** (Requirements), co-edit Markdown with live cursors, add images, or import Markdown, plain text, and DOCX. Link a section to a screen with `[Choose topics](#page/edit)`.
2. **Invite reviewers.** Projects start private. The owner uses **分享** (Share) to grant editor, commenter, or viewer access. Each member needs an account on the same deployment.
3. **Discuss a specific version.** Anchor a thread to selected text or a point on an artboard. Independent canvas edits merge. Conflicting edits require a choice. Save with ⌘S or Ctrl+S to publish a new version to project members.
4. **Approve a handoff.** In **交付** (Handoff), assign reviewers, compare versions, and resolve outstanding threads. The owner confirms delivery after the required reviews pass and working drafts are settled. Later edits start a new draft.

An owner can also create a revocable, expiring link to one saved version. Anyone with that link can read and download that snapshot. It excludes internal discussions, membership, and later edits. Use named membership for restricted access.

## Connect an AI client

Forma exposes a Streamable HTTP Model Context Protocol endpoint. Each participant brings their own AI client. Forma does not require a model API key.

1. Open a private project, choose **连接 AI** (Connect AI), and issue a project token for one client. Start with read access.
2. In the client, set the endpoint to `http://127.0.0.1:7821/mcp` and configure the `Authorization` header with `Bearer <token>`. Store the token in the client's secret store. For a remote client, use an HTTPS origin it can reach.
3. Ask the client to call `read_project` with `{"view":"outline"}`. Check the project title, role, and version before granting write access.

| Scope | Examples |
| --- | --- |
| Read | `list_versions`, `read_version`, `inspect_design`, `list_threads`, `review_status` |
| Comment | Start a thread with `add_comment` or reply with `reply_comment` |
| Edit | Read `design_schema` and the project connector catalog, preflight changes with `apply_design`, then explicitly save a new version |

Tokens are limited by the member's current role. Even read access includes project history and discussions. Keep tokens out of source control, prompts, and screenshots. Review the data policy of any external AI provider you connect.

Try this prompt with an editing client.

> Read the saved requirements and inspect the design. Find the topic selector. Show me which layers control the selection limit, the save action, and the next screen. Propose a change to the maximum, run a dry run with apply_design, and report validation issues. Wait for my approval before saving.

See the [MCP tool reference](docs/mcp.md) and [design format](docs/design.md) for client configuration, stable IDs, and examples.

## Deployment

The default local setup allows registration. Before giving a team access, configure a public HTTPS origin, set a private registration code, and provide persistent local storage. Use [.env.example](.env.example) as a starting point. HTTPS deployments require a registration code of at least 16 bytes.

Forma runs as a single Go service with SQLite in WAL mode. Run one instance per data directory. Keep the database on a local filesystem. For a native installation, create an online backup with `./bin/forma-admin backup > backup.db` and protect it like the original database. Test restoration before upgrading.

Read the [deployment and recovery guide](docs/deploy.md) for reverse proxy settings, container backups, and restore steps. Multi-instance failover, enterprise SSO, and MCP OAuth are outside the current feature set.

## Development

The client uses React, TypeScript, Vite, and CodeMirror. The backend uses Go, SQLite, and the [Go MCP SDK](https://github.com/modelcontextprotocol/go-sdk).

After the first build, run the checks from the repository root.

```sh
make test
```

For hot reload, stop the local production server, run the command below, then run `cd web && npm run dev` in another terminal. Open [the development server](http://127.0.0.1:5173).

```sh
FORMA_DB=data/dev.db FORMA_ORIGIN=http://127.0.0.1:5173 go run .
```

For a bug report, include the browser, steps to reproduce, expected behavior, and a small sanitized example. For a pull request, describe the user-visible change, add regression coverage, and include screenshots for UI changes.

## Further reading

[Interaction guide](docs/interactions.md) · [Collaboration](docs/realtime.md) · [Review workflow](docs/workflow.md) · [HTTP API](docs/api.md) · [Images](docs/media.md) · [Verification](docs/verification.md)

## Gallery

<p align="center">
  <img src="docs/promo/dark.webp" width="73%" alt="Forma in dark mode, from a requirement to a working prototype">
  <img src="docs/promo/dark-vertical.webp" width="23%" alt="Dark mode vertical cover with three invitation screens">
</p>

The topic picker and room booking screenshots use custom dark palettes. The sample files keep their original colors.

<details>
<summary>Light mode · 48-second walkthrough, 16-second vertical cut and screenshots</summary>

<p align="center">
  <img src="docs/promo/light.webp" width="73%" alt="Forma in light mode, from a requirement to a working prototype">
  <img src="docs/promo/light-vertical.webp" width="23%" alt="Light mode vertical cover with three invitation screens">
</p>

https://github.com/user-attachments/assets/7fe2a9c9-cf94-43cf-ba43-9df78c714f63

https://github.com/user-attachments/assets/b1420c7d-7d46-481a-bd2e-b0e49ccc1402

![The invitation flow and its review thread in light mode](docs/promo/workspace-light.png)

[Icon picker](docs/rooms-icons.png) · [Screen connections](docs/prototype-wire.png) · [Choose a time](docs/rooms-find.png) · [Confirm a booking](docs/rooms-confirm.png)

</details>

## License

Forma Studio is licensed under the [Apache License, Version 2.0](LICENSE). Third-party packages, icons, and photographs retain their own licenses.

See [image credits](docs/credits.md) and [third-party notices](docs/THIRD_PARTY_NOTICES.txt) for bundled assets and dependencies.
