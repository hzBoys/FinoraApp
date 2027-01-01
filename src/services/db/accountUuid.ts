/**
 * Whether a value is a Supabase UUID. `create_transaction_atomic` takes
 * `p_account_id uuid`, so anything else must be sent as null instead of letting
 * the RPC reject the whole call.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAccountUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export type AccountRef = { account_id: number | string };

export type ResolvedTransactionAccount = {
  /** Value to send as p_account_id; null when no account can be attributed. */
  uuid: string | null;
  /** True when the caller asked for an account that has no server row. */
  unattributed: boolean;
};

/**
 * Map the account a transaction should hit onto the UUID the RPC accepts.
 *
 * A local/demo account carries a numeric id and has no `accounts` row at all.
 * Sending that id would make the RPC reject the call and the transaction would
 * land with `account_id: null` — the balance silently never moved. Returning
 * null here is honest: the transaction is still recorded, just not attributed.
 */
export function resolveTransactionAccount(
  accountId: number | string | undefined | null,
  accounts: readonly AccountRef[]
): ResolvedTransactionAccount {
  if (isAccountUuid(accountId)) {
    return { uuid: accountId.trim(), unattributed: false };
  }

  // A numeric id can still correspond to a loaded row that *does* have a UUID;
  // look it up rather than discarding the attribution.
  if (accountId !== undefined && accountId !== null) {
    const match = accounts.find((a) => String(a.account_id) === String(accountId));
    if (match && isAccountUuid(match.account_id)) {
      return { uuid: match.account_id.trim(), unattributed: false };
    }
    return { uuid: null, unattributed: true };
  }

  return { uuid: null, unattributed: false };
}
