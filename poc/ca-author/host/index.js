export const name = 'ca-author-poc-host';

export function apply(ctx) {
  console.info('[ca-author-poc] Host loaded');
  ctx.effect(() => () => console.info('[ca-author-poc] Host disposed'));
}
