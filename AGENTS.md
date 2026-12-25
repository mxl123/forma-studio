# Forma Studio

本仓库为 Forma Studio（Go + SQLite WAL + 内嵌 React/Vite 前端）。

## 前端扩展契约（`@edition`）

前端通过 Vite 与 TypeScript 路径别名 `@edition`（默认指向 `web/src/edition.ts`）暴露扩展契约，便于外部发行版或自定义构建在不侵入核心组件的前提下扩展界面：

- `name`：品牌显示名称（默认 `'Forma'`）。
- `routes`：自定义 hash 路由列表（`EditionRoute`）。
- `slots`：页面插槽（`authMethods`、`homeTopBarExtra`、`homeHeaderExtra`、`workspaceTopBarExtra`、`designTools`、`accessMemberExtra`、`accessShareExtra`）。
- `overrides`：整页组件覆写（`ProjectHome`、`Auth`）。

提交 PR 维护前端时请遵守：

- `web/src/edition.ts` 的默认导出保持中立空实现（no-op）；
- 修改 `web/src/main.tsx`、`Account.tsx`、`ProjectHome.tsx`、`Access.tsx`、`ui.tsx` 时保持现有 `@edition` 扩展点与类型定义向后兼容；
- 新增扩展点时同步补充 `web/src/edition.ts` 的类型声明和默认空值，并通过 `web/` 下的类型检查与构建。

## 验证命令

```sh
cd web && npm test && npm run build
cd .. && go vet ./... && go test -race ./...
```
