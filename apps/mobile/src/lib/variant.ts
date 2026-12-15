import type { Role } from "@kafeel/shared";
import Constants from "expo-constants";

/**
 * Which of the two apps this build is. Set by APP_VARIANT in app.config.ts.
 * There is no separate admin app: admins sign in through the sponsor app and
 * get the admin screens (decision 0005).
 */
export const variant = (Constants.expoConfig?.extra?.variant ?? "sponsor") as "sponsor" | "worker";

/** The account roles that can use this app. */
export const appRoles: readonly Role[] = variant === "worker" ? ["worker"] : ["sponsor", "admin"];

export const roleFitsApp = (role: string | null | undefined): role is Role =>
  appRoles.includes(role as Role);
