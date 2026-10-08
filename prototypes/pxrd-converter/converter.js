/* Standalone experimental-data prototype; no application or simulation dependencies. */
(() => {
  'use strict';
  const children = (node, name) => Array.from(node.childNodes).filter(n => n.nodeType === 1 && n.localName === name);
  const one = (node, name) => {
    const matches = children(node, name);
    if (matches.length !== 1) throw new Error(`Expected one ${name} element.`);
    return matches[0];
  };
  const numbers = (node) => {
    const tokens = node.textContent.trim().split(/\s+/);
    if (!tokens.length || tokens.some(t => !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t))) throw new Error(`Invalid numbers in ${node.localName}.`);
    const values = tokens.map(Number);
    if (values.some(v => !Number.isFinite(v))) throw new Error('Non-finite data value.');
    return values;
  };
  const scalar = node => {
    const values = numbers(node);
    if (values.length !== 1) throw new Error(`Expected one value in ${node.localName}.`);
    return values[0];
  };
  function parseScan(scan, index) {
    const data = one(scan, 'dataPoints');
    const positions = children(data, 'positions').filter(p => p.getAttribute('axis') === '2Theta');
    if (positions.length !== 1) throw new Error('A single 2Theta axis is required; rocking curves and other axes are not powder 2θ patterns.');
    const pos = positions[0];
    if (!['deg', 'degree', 'degrees'].includes(pos.getAttribute('unit').toLowerCase())) throw new Error('2Theta positions must be in degrees.');
    const intensityNodes = [...children(data, 'intensities'), ...children(data, 'counts')];
    if (intensityNodes.length !== 1) throw new Error('Expected one intensities or counts array.');
    const intensity = numbers(intensityNodes[0]);
    if (intensity.length < 2 || intensity.length > 200000) throw new Error('A scan must have 2–200,000 points.');
    let angles;
    const lists = children(pos, 'listPositions');
    if (lists.length) {
      if (lists.length !== 1 || children(pos, 'startPosition').length || children(pos, 'endPosition').length) throw new Error('Ambiguous 2Theta positions.');
      angles = numbers(lists[0]);
    } else {
      const start = scalar(one(pos, 'startPosition'));
      const end = scalar(one(pos, 'endPosition'));
      angles = intensity.map((_, i) => i === intensity.length - 1 ? end : start + (end - start) * i / (intensity.length - 1));
    }
    if (angles.length !== intensity.length) throw new Error('Angle and intensity counts do not match.');
    if (angles.some(a => a < 0 || a > 180)) throw new Error('2Theta must be between 0 and 180 degrees.');
    const direction = Math.sign(angles[1] - angles[0]);
    if (!direction || angles.some((a, i) => i > 0 && Math.sign(a - angles[i - 1]) !== direction)) throw new Error('Angles must be strictly increasing or decreasing.');
    const points = angles.map((twoTheta, i) => ({ twoTheta, intensity: intensity[i] }));
    if (direction < 0) points.reverse();
    const warnings = [];
    if (scan.getAttribute('status') && scan.getAttribute('status') !== 'Completed') warnings.push(`Scan status: ${scan.getAttribute('status')}.`);
    if (!intensity.some(v => v > 0)) warnings.push('No positive intensities: the current application cannot display this pattern.');
    return { index, points, unit: intensityNodes[0].getAttribute('unit') || 'unspecified', warnings };
  }
  function parseXrdml(text, Parser = globalThis.DOMParser) {
    if (text.length > 10000000) throw new Error('Choose a file smaller than 10 MB.');
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('XML document types and entities are not supported.');
    const doc = new Parser().parseFromString(text, 'application/xml');
    if (!doc.documentElement || doc.getElementsByTagName('parsererror').length || doc.getElementsByTagNameNS('*', 'parsererror').length) throw new Error('Malformed XML.');
    if (doc.documentElement.localName !== 'xrdMeasurements') throw new Error('This is not an XRDML xrdMeasurements document.');
    const scans = children(doc.documentElement, 'xrdMeasurement').flatMap(m => children(m, 'scan'));
    if (!scans.length) throw new Error('No scans found.');
    return scans.map((scan, i) => {
      try { return parseScan(scan, i + 1); }
      catch (error) { return { index: i + 1, error: error.message }; }
    });
  }
  function toXY(scan) {
    if (!scan.points?.length) throw new Error('Select a valid scan.');
    // Exactly two numeric columns; no resampling, normalization or count-time correction.
    return scan.points.map(p => `${p.twoTheta}\t${p.intensity}`).join('\n') + '\n';
  }
  function selectColumns(block, xIndex, yIndex) {
    if (xIndex === yIndex) throw new Error('Choose different X and intensity columns.');
    const xs = block.columns[xIndex]?.values, ys = block.columns[yIndex]?.values;
    if (!xs || !ys || xs.length !== ys.length || xs.length < 2) throw new Error('Choose two columns with matching data lengths.');
    if (xs.some(v => !Number.isFinite(v) || v < 0 || v > 180) || ys.some(v => !Number.isFinite(v))) throw new Error('For PXRD import, X must be 2θ in degrees (0–180) and intensities must be finite.');
    const points = xs.map((twoTheta, i) => ({twoTheta, intensity:ys[i]})).sort((a,b)=>a.twoTheta-b.twoTheta);
    if (points.some((p,i)=>i>0 && p.twoTheta===points[i-1].twoTheta)) throw new Error('Duplicate X values: select a single scan with distinct 2θ values.');
    return {index:block.index,points,unit:'original values',warnings:ys.some(v=>v>0)?[]:['No positive intensities: the current application cannot display this pattern.']};
  }
  globalThis.PxrdConverter = { parseXrdml, toXY, selectColumns };
})();
