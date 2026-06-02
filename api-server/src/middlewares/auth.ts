import { Request, Response, NextFunction } from "express";
import { db, stripMongoId } from "db";

declare global {
  namespace Express {
    interface Request {
      userId?: number;
      user?: {
        id: number;
        name: string;
        email: string;
        role?: "user" | "admin";
        subscriptionStatus?: "inactive" | "pending" | "active" | "expired" | "suspended";
        subscriptionPlan?: "monthly" | "yearly" | null;
        subscriptionEndsAt?: Date | null;
      };
      admin?: boolean;
    }
  }
}

const isExpired = (endsAt?: Date | string | null): boolean => {
  if (!endsAt) return true;
  return new Date(endsAt).getTime() < Date.now();
};

export const isSubscriptionActive = (user: {
  subscriptionStatus?: string | null;
  subscriptionEndsAt?: Date | string | null;
}): boolean => user.subscriptionStatus === "active" && !isExpired(user.subscriptionEndsAt);

export const refreshSubscriptionState = async <T extends {
  id: number;
  isActive?: boolean;
  subscriptionStatus?: "inactive" | "pending" | "active" | "expired" | "suspended";
  subscriptionEndsAt?: Date | null;
}>(user: T): Promise<T> => {
  if (user.subscriptionStatus === "active" && isExpired(user.subscriptionEndsAt)) {
    await db.users.updateOne(
      { id: user.id },
      { $set: { subscriptionStatus: "expired", isActive: false, updatedAt: new Date() } },
    );
    return { ...user, isActive: false, subscriptionStatus: "expired" as const };
  }

  return user;
};

export const authMiddleware = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.header("authorization");
  const token = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!token) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  const user = stripMongoId(await db.users.findOne(
    { sessionToken: token },
    { projection: { id: 1, name: 1, email: 1, isActive: 1, role: 1, subscriptionStatus: 1, subscriptionPlan: 1, subscriptionEndsAt: 1 } },
  ));

  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  const freshUser = await refreshSubscriptionState(user);

  if (!freshUser.isActive && freshUser.subscriptionStatus !== "expired" && freshUser.subscriptionStatus !== "suspended") {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  req.userId = user.id;
  req.user = {
    id: freshUser.id,
    name: freshUser.name,
    email: freshUser.email,
    role: freshUser.role,
    subscriptionStatus: freshUser.subscriptionStatus,
    subscriptionPlan: freshUser.subscriptionPlan,
    subscriptionEndsAt: freshUser.subscriptionEndsAt,
  };
  next();
};

export const requireActiveSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  if (!req.user || !isSubscriptionActive(req.user)) {
    res.status(402).json({
      error: "Active subscription required.",
      subscriptionRequired: true,
      subscriptionStatus: req.user?.subscriptionStatus ?? "inactive",
    });
    return;
  }

  next();
};
