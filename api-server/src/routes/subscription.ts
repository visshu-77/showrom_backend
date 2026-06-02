import { Router, type IRouter } from "express";
import { db, insertWithId, stripMongoId } from "db";
import { authMiddleware } from "../middlewares/auth";

const router: IRouter = Router();

const plans = {
  monthly: { amount: 399, label: "Monthly", durationDays: 30 },
  yearly: { amount: 4599, label: "Yearly", durationDays: 365 },
} as const;

router.get("/subscription", authMiddleware, async (req, res): Promise<void> => {
  const latestRequest = await db.paymentRequests
    .find({ userId: req.userId! })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();

  res.json({
    user: req.user,
    plans,
    payment: {
      // qrUrl: process.env.PAYMENT_QR_URL ?? "../assets/qr_code.png",
      qrUrl: "./src/assets/qr_code.png",
      upiId: process.env.PAYMENT_UPI_ID ?? "",
      bankDetails: process.env.PAYMENT_BANK_DETAILS ?? "",
    },
    latestRequest: latestRequest ? stripMongoId(latestRequest) : null,
  });
});

router.post("/subscription/payment-requests", authMiddleware, async (req, res): Promise<void> => {
  const plan = req.body?.plan as keyof typeof plans | undefined;
  const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
  const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";

  if (!plan || !(plan in plans)) {
    res.status(400).json({ error: "Choose a valid plan." });
    return;
  }

  const existingPending = await db.paymentRequests.findOne({ userId: req.userId!, status: "pending" });
  if (existingPending) {
    res.status(409).json({ error: "You already have a pending payment request." });
    return;
  }

  const request = await insertWithId(db.paymentRequests, "paymentRequests", {
    userId: req.userId!,
    plan,
    amount: plans[plan].amount,
    status: "pending",
    reference: reference || null,
    note: note || null,
    approvedAt: null,
  });

  await db.users.updateOne(
    { id: req.userId! },
    { $set: { subscriptionStatus: "pending", isActive: true, updatedAt: new Date() } },
  );

  res.status(201).json(stripMongoId(request));
});

export default router;
