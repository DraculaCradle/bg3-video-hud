// Foundry V14 ActiveEffect duration display.
// Display only; native mechanics, expiration and visibility unchanged.
export function formatConditionDuration(duration) {
  if (!duration) return undefined;
  const unit = duration.units === 'rounds' ? '轮' : duration.units === 'turns' ? '回合' : undefined;
  const remaining = duration.remaining;
  if (!unit || !Number.isFinite(remaining)) return duration.label;
  if (duration.expired === true) return '已过期';
  if (remaining < 0) return '已超时';
  return `剩余 ${remaining} ${unit}`;
}