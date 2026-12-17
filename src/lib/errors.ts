const MESSAGES = {
  UNAUTHENTICATED: "Your session has ended. Sign in again and retry.",
  INVALID_REQUEST: "Something in this request is missing. Refresh the page and try again.",
  INVALID_AMOUNT: "Enter an amount in rupees, with at most two decimal places.",
  AMOUNT_TOO_LARGE: "The most you can use in one go is ₹1,00,00,000.",
  INVALID_NOTE: "Keep the note under 140 characters.",
  INVALID_ACCOUNT_NAME: "Give the account a name of up to 60 characters.",
  DUPLICATE_ACCOUNT_NAME: "You already have an account with that name. Choose a different one.",
  ACCOUNT_LIMIT: "You already have 10 accounts, which is the limit in this demo.",
  TRANSFER_LIMIT: "You've made 200 transfers in the last 24 hours, which is the limit in this demo.",
  SOURCE_NOT_FOUND: "That source account isn't available. Pick one of your accounts.",
  RECIPIENT_NOT_FOUND: "No active account has that number. Check the 12 digits and try again.",
  SAME_ACCOUNT: "The money is already in that account. Choose a different recipient.",
  SOURCE_INACTIVE: "This account is frozen or closed, so it can't send money.",
  RECIPIENT_INACTIVE: "The recipient account can't receive money right now.",
  CURRENCY_MISMATCH: "These two accounts use different currencies.",
  INSUFFICIENT_FUNDS: "There isn't enough balance in that account for this transfer.",
  IDEMPOTENCY_MISMATCH: "This request was already used with different details. Start again.",
  LOOKUP_LIMIT: "You've checked a lot of account numbers in the last hour. Wait a while and try again.",
  TRANSFER_CANCELLED: "You cancelled this transfer, so it wasn't sent. Start a new one.",
  UNKNOWN: "Something went wrong on our side. Try again in a moment.",
} as const;

export type ErrorCode = keyof typeof MESSAGES;

export const errorMessage = (code: ErrorCode) => MESSAGES[code];

/** Server-side diagnostics. Only the operation and error code: messages can contain user data. */
export function logError(operation: string, error: { code?: string; status?: number }) {
  console.error(`${operation} failed`, { code: error.code, status: error.status });
}

/** Our database functions raise P0001 with a code as the message. Anything else is UNKNOWN. */
export function toErrorCode(error: { code?: string; message?: string }): ErrorCode {
  if (error.code === "P0001" && error.message && error.message in MESSAGES) return error.message as ErrorCode;
  return "UNKNOWN";
}
