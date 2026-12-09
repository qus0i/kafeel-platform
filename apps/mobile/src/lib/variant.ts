import type { Role } from "@kafeel/shared";
import Constants from "expo-constants";

/** Which of the three apps this build is. Set by APP_VARIANT in app.config.ts. */
export const variant = (Constants.expoConfig?.extra?.variant ?? "sponsor") as Role;
