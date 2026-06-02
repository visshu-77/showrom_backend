import { z } from "zod/v4";

export const insertPaymentRequestSchema = z.object({
  userId: z.number(),
  plan: z.enum(["monthly", "yearly"]),
  amount: z.number(),
  status: z.enum(["pending", "approved", "rejected"]).default("pending"),
  reference: z.string().nullish(),
  note: z.string().nullish(),
  approvedAt: z.date().nullish(),
});

export type InsertPaymentRequest = z.infer<typeof insertPaymentRequestSchema>;
export type PaymentRequest = InsertPaymentRequest & {
  id: number;
  createdAt: Date;
  updatedAt: Date;
};
