import { z } from "zod";
import { cleanAccountNumber, parseAmount } from "@/lib/money";

export const loginSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(1, "Enter your name.").max(100, "Keep your name under 100 characters."),
    email: z.email("Enter a valid email address."),
    password: z.string().min(8, "Use at least 8 characters.").max(72, "Use 72 characters or fewer."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "The passwords don't match." });

export const accountSchema = z.object({
  name: z.string().trim().min(1, "Give the account a name.").max(60, "Keep the name under 60 characters."),
  opening: z.string().transform((v, ctx) => {
    const amount = parseAmount(v.trim() || "0");
    if (amount === null) {
      ctx.addIssue({ code: "custom", message: "Enter 0 or more, with at most two decimal places." });
      return z.NEVER;
    }
    return amount;
  }),
  key: z.uuid(),
});

export const transferSchema = z.object({
  sourceId: z.uuid("Choose the account to send from."),
  recipient: z.string().transform((v, ctx) => {
    const n = cleanAccountNumber(v);
    if (n === null) {
      ctx.addIssue({ code: "custom", message: "Account numbers are 12 digits." });
      return z.NEVER;
    }
    return n;
  }),
  amount: z.string().transform((v, ctx) => {
    const amount = parseAmount(v);
    if (amount === null || /^0+(\.0+)?$/.test(amount)) {
      ctx.addIssue({ code: "custom", message: "Enter an amount above zero, with at most two decimal places." });
      return z.NEVER;
    }
    return amount;
  }),
  note: z.string().trim().max(140, "Keep the note under 140 characters."),
});
