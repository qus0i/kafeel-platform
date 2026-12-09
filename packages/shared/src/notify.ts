import { z } from "zod";

/** "ExponentPushToken[...]" as returned by expo-notifications. */
export const pushTokenSchema = z
  .string()
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/, "Expo push token");

export const registerPushTokenSchema = z.object({
  token: pushTokenSchema,
  platform: z.enum(["ios", "android"]),
});
export const removePushTokenSchema = z.object({ token: pushTokenSchema });
