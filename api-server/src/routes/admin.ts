import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { randomBytes, timingSafeEqual } from "crypto";
import { db, stripMongoId } from "db";

const router: IRouter = Router();
const adminSessions = new Set<string>();

const plans = {
  monthly: { amount: 399, durationDays: 30 },
  yearly: { amount: 4599, durationDays: 365 },
} as const;

const safeEqual = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
};

const adminMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  const authHeader = req.header("authorization");
  const token = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!token || !adminSessions.has(token)) {
    res.status(401).json({ error: "Admin authentication required." });
    return;
  }

  next();
};

const addDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

router.post("/admin/signin", (req, res): void => {
  const configuredEmail = process.env.ADMIN_EMAIL;
  const configuredPassword = process.env.ADMIN_PASSWORD;

  if (!configuredEmail || !configuredPassword) {
    res.status(500).json({ error: "ADMIN_EMAIL and ADMIN_PASSWORD must be configured." });
    return;
  }

  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!safeEqual(email, configuredEmail.trim().toLowerCase()) || !safeEqual(password, configuredPassword)) {
    res.status(401).json({ error: "Invalid admin credentials." });
    return;
  }

  const token = randomBytes(32).toString("hex");
  adminSessions.add(token);
  res.json({ token });
});

router.get("/admin/overview", adminMiddleware, async (_req, res): Promise<void> => {
  const users = await db.users.find({ role: { $ne: "admin" } }).sort({ createdAt: -1 }).toArray();

  const rows = await Promise.all(users.map(async (userRow) => {
    const user = stripMongoId(userRow);
    const [productCount, categoryCount, orderCount, customerCount, staffCount, latestRequest] = await Promise.all([
      db.products.countDocuments({ userId: user.id }),
      db.categories.countDocuments({ userId: user.id }),
      db.orders.countDocuments({ userId: user.id }),
      db.customers.countDocuments({ userId: user.id }),
      db.staff.countDocuments({ userId: user.id }),
      db.paymentRequests.find({ userId: user.id }).sort({ createdAt: -1 }).limit(1).next(),
    ]);

    const { passwordHash: _passwordHash, sessionToken: _sessionToken, ...safeUser } = user;

    return {
      ...safeUser,
      productCount,
      categoryCount,
      orderCount,
      customerCount,
      staffCount,
      latestPaymentRequest: latestRequest ? stripMongoId(latestRequest) : null,
    };
  }));

  const pendingRequests = await db.paymentRequests.find({ status: "pending" }).sort({ createdAt: -1 }).toArray();

  res.json({
    users: rows,
    pendingRequests: pendingRequests.map(stripMongoId),
    stats: {
      totalUsers: rows.length,
      activeSubscriptions: rows.filter((user) => user.subscriptionStatus === "active").length,
      pendingPayments: pendingRequests.length,
      expiredUsers: rows.filter((user) => user.subscriptionStatus === "expired" || user.subscriptionStatus === "suspended").length,
    },
  });
});

router.patch("/admin/payment-requests/:id", adminMiddleware, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const action = req.body?.action;

  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid request id." });
    return;
  }

  if (action !== "approve" && action !== "reject") {
    res.status(400).json({ error: "Action must be approve or reject." });
    return;
  }

  const paymentRequest = stripMongoId(await db.paymentRequests.findOne({ id }));
  if (!paymentRequest) {
    res.status(404).json({ error: "Payment request not found." });
    return;
  }

  if (paymentRequest.status !== "pending") {
    res.status(409).json({ error: "Payment request is already processed." });
    return;
  }

  if (action === "reject") {
    await db.paymentRequests.updateOne(
      { id },
      { $set: { status: "rejected", updatedAt: new Date() } },
    );
    await db.users.updateOne(
      { id: paymentRequest.userId },
      { $set: { subscriptionStatus: "inactive", updatedAt: new Date() } },
    );
    res.json({ success: true });
    return;
  }

  const user = stripMongoId(await db.users.findOne({ id: paymentRequest.userId }));
  const plan = plans[paymentRequest.plan];
  const startsFrom = user?.subscriptionEndsAt && new Date(user.subscriptionEndsAt).getTime() > Date.now()
    ? new Date(user.subscriptionEndsAt)
    : new Date();
  const subscriptionEndsAt = addDays(startsFrom, plan.durationDays);

  await Promise.all([
    db.paymentRequests.updateOne(
      { id },
      { $set: { status: "approved", approvedAt: new Date(), updatedAt: new Date() } },
    ),
    db.users.updateOne(
      { id: paymentRequest.userId },
      {
        $set: {
          isActive: true,
          subscriptionStatus: "active",
          subscriptionPlan: paymentRequest.plan,
          subscriptionEndsAt,
          updatedAt: new Date(),
        },
      },
    ),
  ]);

  res.json({ success: true, subscriptionEndsAt });
});

export default router;
