import { Account } from "../../generated/prisma/client";
import { formatMinor, serializeMinor } from "../../lib/money";

export function serializeAccount(account: Account) {
  return {
    id: account.id,
    userId: account.userId,
    currency: account.currency,
    status: account.status,
    balance: formatMinor(account.balanceMinor),
    balanceMinor: serializeMinor(account.balanceMinor),
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}
