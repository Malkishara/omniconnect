export function acceptsCommentChange(
  field: string,
  value: { item?: string; verb?: string },
) {
  if (field === 'comments') return value.verb !== 'remove';
  return field === 'feed' && value.item === 'comment' && value.verb !== 'remove';
}
