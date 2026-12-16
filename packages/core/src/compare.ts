export function compareIds(senderIds: string[], recipientIds: string[]) {
  const senderSet = new Set(senderIds);
  const recipientSet = new Set(recipientIds);
  const missingIds = senderIds.filter(id => !recipientSet.has(id));
  const extraIds = recipientIds.filter(id => !senderSet.has(id));
  const sharedSender = senderIds.filter(id => recipientSet.has(id));
  const sharedRecipient = recipientIds.filter(id => senderSet.has(id));
  // With unique IDs, the LCS covers all common IDs iff these projections are equal.
  const orderMismatch = sharedSender.some((id, index) => id !== sharedRecipient[index]);
  return {
    matched: !missingIds.length && !extraIds.length && !orderMismatch,
    senderCount: senderIds.length, recipientCount: recipientIds.length,
    missingCount: missingIds.length, extraCount: extraIds.length,
    senderIds, recipientIds, missingIds, extraIds, orderMismatch,
  };
}
