const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const fmtInt = (n: number) => nf.format(Math.round(n));

export const fmtPct = (x: number) => {
  const v = Math.round(x * 1000) / 10;
  return (Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)) + '%';
};

export const fmtSoles = (n: number) => 'S/ ' + nf.format(Math.round(n));
