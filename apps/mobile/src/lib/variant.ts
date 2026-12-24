import type { Role } from "@kafeel/shared";
import Constants from "expo-constants";
import * as Updates from "expo-updates";

/**
 * Which of the two apps this build is. Set by APP_VARIANT in app.config.ts.
 * There is no separate admin app: admins sign in through the sponsor app and
 * get the admin screens (decision 0005).
 */
export const variant = (Constants.expoConfig?.extra?.variant ?? "sponsor") as "sponsor" | "worker";

/**
 * A build for App Store / Google Play. There the subscription is only sold
 * through the store (Apple 3.1.1, Play payments policy), never a web checkout.
 * The channel is part of the installed build; `expoConfig` comes from the last
 * over-the-air update, which is published outside a build and has no storeBuild.
 */
export const storeBuild =
  Constants.expoConfig?.extra?.storeBuild === true || Updates.channel === "production";

/** The account roles that can use this app. */
export const appRoles: readonly Role[] = variant === "worker" ? ["worker"] : ["sponsor", "admin"];

export const roleFitsApp = (role: string | null | undefined): role is Role =>
  appRoles.includes(role as Role);
