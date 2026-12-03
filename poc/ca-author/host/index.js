export const name = 'skill-studio-poc-host';

export function apply(ctx) {
  console.info('[skill-studio-poc] Host loaded');
  ctx.effect(() => () => console.info('[skill-studio-poc] Host disposed'));
}
