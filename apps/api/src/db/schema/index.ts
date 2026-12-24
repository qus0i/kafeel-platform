// Each module adds its tables in its own file here and re-exports it below.
// Migrations are generated with `pnpm db:generate`.
export { timestamps } from "./_columns";
export * from "./auth";
export * from "./billing";
export * from "./chat";
export * from "./consent";
export * from "./links";
export * from "./location";
export * from "./notify";
export * from "./releases";
export * from "./salary";
export * from "./screen";
