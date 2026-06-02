import { z } from "zod/v4";

export const insertUserSchema = z.object({
  name: z.string(),
  email: z.string(),
  passwordHash: z.string(),
  invoiceLogoUrl: z.string().nullish(),
  isActive: z.boolean().default(true),
  role: z.enum(["user", "admin"]).default("user"),
  subscriptionStatus: z.enum(["inactive", "pending", "active", "expired", "suspended"]).default("inactive"),
  subscriptionPlan: z.enum(["monthly", "yearly"]).nullish(),
  subscriptionEndsAt: z.date().nullish(),
  lastLoginAt: z.date().nullish(),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = InsertUser & {
  id: number;
  invoiceLogoUrl?: string | null;
  sessionToken?: string | null;
  role?: "user" | "admin";
  subscriptionStatus?: "inactive" | "pending" | "active" | "expired" | "suspended";
  subscriptionPlan?: "monthly" | "yearly" | null;
  subscriptionEndsAt?: Date | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
