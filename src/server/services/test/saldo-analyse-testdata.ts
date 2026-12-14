// Personal data: import only from server code, never from a page or component, or it ends up in the public bundle.

/** Excluded with "zonder": the account, its balance and every pass linked to it. Matched on ID; the email is a label. */
export const TEST_ACCOUNTS: readonly { id: string; email: string }[] = [
  { id: "B04B7EBF-A6EB-41CD-B8018256B61D3DF5", email: "versluis.hans@gmail.com" },
];

/** Test passes without an account (accounts_pasids.PasID), excluded from the pass lists with "zonder". */
export const TEST_PASSES: readonly string[] = [];
