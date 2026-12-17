export type Account = {
  id: string;
  account_number: string;
  account_name: string;
  holder_name: string;
  balance: string;
  status: "active" | "frozen" | "closed";
  created_at: string;
};

export type HistoryRow = {
  id: string;
  seq: number;
  account_id: string;
  account_name: string;
  account_number: string;
  entry_type: "CREDIT" | "DEBIT";
  amount: string;
  created_at: string;
  reference: string | null;
  description: string | null;
  status: "completed" | null;
  from_account_number: string | null;
  to_account_number: string | null;
};
