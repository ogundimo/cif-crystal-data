/** Unicode subscripts also work in native selectors, plot legends and exported labels. */
export function formulaPhaseNames(formulas: (string | undefined)[]): string[] {
  const labels = formulas.map((formula,i) => {
    const compact = formula?.replace(/\s+/g, '') || '';
    if (!compact || compact === '?' || compact === '.') return `Phase ${i + 1}`;
    return compact.replace(/([A-Za-z)\]])(\d+(?:\.\d+)?)/g, (_match, symbol: string, count: string) =>
      symbol + count.replace(/\d/g, digit => '₀₁₂₃₄₅₆₇₈₉'[Number(digit)]));
  });
  // Identical compositions still need distinct keys for their Bragg reflections.
  const used = new Set<string>();
  return labels.map(label => {
    let name = label, index = 1;
    while (used.has(name)) name = `${label} [${++index}]`;
    used.add(name);
    return name;
  });
}
