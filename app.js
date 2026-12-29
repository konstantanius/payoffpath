/* Payoff Path — Debt Snowball vs Avalanche simulator
   Pure math, runs fully in the browser. No data leaves the device. */
'use strict';

const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
const fmtUSD = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fmtUSD2 = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthName = d => d.toLocaleString('en-US', { month: 'long', year: 'numeric' });

const tbody = $('#debtRows');

function addRow(name = '', balance = '', apr = '', min = '') {
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td><input type="text" class="in-name" placeholder="e.g. Visa — Chase" value="${escapeAttr(name)}" aria-label="Debt name" /></td>
    <td><input type="number" class="in-balance" placeholder="5000" min="0" step="1" value="${escapeAttr(balance)}" inputmode="decimal" aria-label="Balance in dollars" /></td>
    <td><input type="number" class="in-apr" placeholder="24.99" min="0" max="100" step="0.01" value="${escapeAttr(apr)}" inputmode="decimal" aria-label="APR percentage" /></td>
    <td><input type="number" class="in-min" placeholder="150" min="0" step="1" value="${escapeAttr(min)}" inputmode="decimal" aria-label="Minimum payment per month" /></td>
    <td><button class="remove-row" type="button" aria-label="Remove debt">&times;</button></td>`;
  tr.querySelector('.remove-row').addEventListener('click', () => {
    tr.remove();
    if (tbody.children.length === 0) addRow();
  });
  tbody.appendChild(tr);
}
const escapeAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function readDebts() {
  const debts = [];
  for (const tr of tbody.children) {
    const name = $('.in-name', tr).value.trim();
    const balance = parseFloat($('.in-balance', tr).value);
    const apr = parseFloat($('.in-apr', tr).value);
    const min = parseFloat($('.in-min', tr).value);
    const anyFilled = name || !isNaN(balance) || !isNaN(apr) || !isNaN(min);
    if (!anyFilled) continue;
    debts.push({ name: name || `Debt ${debts.length + 1}`, balance, apr, min });
  }
  return debts;
}

function validate(debts, extra) {
  if (debts.length === 0) return 'Add at least one debt (a balance above $0).';
  for (const d of debts) {
    if (isNaN(d.balance) || d.balance <= 0) return `"${d.name}": balance must be greater than $0.`;
    if (isNaN(d.apr) || d.apr < 0 || d.apr > 100) return `"${d.name}": APR must be between 0 and 100.`;
    if (isNaN(d.min) || d.min < 0) return `"${d.name}": minimum payment can't be negative.`;
  }
  if (isNaN(extra) || extra < 0) return 'Extra payment must be $0 or more.';
  const minSum = debts.reduce((s, d) => s + d.min, 0);
  if (minSum + extra <= 0) return 'Your minimum + extra payments must total more than $0.';
  return null;
}

const ORDERS = {
  snowball: (a, b) => a.bal - b.bal || b.apr - a.apr,
  avalanche: (a, b) => b.apr - a.apr || a.bal - b.bal
};

function simulate(inputDebts, extra, method) {
  const orderFn = ORDERS[method];
  const debts = inputDebts.map(d => ({
    name: d.name, bal: d.balance, min: d.min,
    rate: d.apr / 100 / 12, apr: d.apr, original: d.balance
  }));
  const monthly = [];          // per-month log: { month, date, totalBal, paidOff: [names] }
  const payoffOrder = [];
  let totalInterest = 0;
  let month = 0;
  const start = new Date(); start.setDate(1);

  while (debts.some(d => d.bal > 0.005) && month < 600) {
    month++;
    // interest accrues
    for (const d of debts) {
      if (d.bal <= 0) continue;
      const interest = d.bal * d.rate;
      d.bal += interest;
      totalInterest += interest;
    }
    // pool = extra + minimums of already-dead debts
    const deadMin = debts.filter(d => d.bal <= 0.005).reduce((s, d) => s + d.min, 0);
    let pool = extra + deadMin;
    // pay capped minimums on active debts
    for (const d of debts) {
      if (d.bal <= 0.005) continue;
      const pay = Math.min(d.min, d.bal);
      d.bal -= pay;
      pool += d.min - pay;
    }
    // distribute pool to targets in order (cascade if a target dies)
    const active = debts.filter(d => d.bal > 0.005).sort(orderFn);
    for (const d of active) {
      if (pool <= 0.005) break;
      const pay = Math.min(pool, d.bal);
      d.bal -= pay;
      pool -= pay;
    }
    // record payoffs this month
    const paidOff = [];
    for (const d of debts) {
      if (d.bal <= 0.005 && !d.completed) { d.bal = 0; d.completed = true; d.payoffMonth = month; paidOff.push(d.name); payoffOrder.push({ name: d.name, month }); }
    }
    const totalBal = debts.reduce((s, d) => s + d.bal, 0);
    const dDate = new Date(start.getFullYear(), start.getMonth() + month - 1, 1);
    monthly.push({ month, date: dDate, totalBal, paidOff });
  }

  const debtFree = month >= 600 && debts.some(d => d.bal > 0.005);
  const lastLog = monthly[monthly.length - 1];
  return { monthly, payoffOrder, totalInterest, months: month, debtFreeDate: lastLog ? lastLog.date : start, unable: debtFree };
}

function renderResults(debts, extra) {
  const snow = simulate(debts, extra, 'snowball');
  const ava = simulate(debts, extra, 'avalanche');
  const totalDebt = debts.reduce((s, d) => s + d.balance, 0);
  const saved = snow.totalInterest - ava.totalInterest;

  $('#results').hidden = false;

  // Winner banner
  let banner;
  if (snow.unable && ava.unable) {
    banner = `<strong>Neither plan finishes</strong> within 50 years at these payments — the interest is outrunning your budget. Try raising the extra payment, or talk to a nonprofit credit counselor (NFCC-affiliated agencies are free or low-cost).`;
  } else if (snow.unable) {
    banner = `<strong>Only the Avalanche plan finishes.</strong> At these payments the Snowball plan never clears the debt — another point for highest-APR-first targeting.`;
  } else if (ava.unable) {
    banner = `<strong>Only the Snowball plan finishes.</strong> Interesting — check your inputs; usually Avalanche still wins on pure math.`;
  } else if (Math.abs(saved) < 1) {
    banner = `<strong>It's a tie on interest.</strong> Both methods cost you about the same — pick whichever order keeps you motivated.`;
  } else if (saved > 0) {
    banner = `Avalanche saves you <strong>${fmtUSD(saved)}</strong> in interest (${ava.months} months vs ${snow.months}). Snowball gets your first debt to zero sooner — pick the one you'll actually stick with.`;
  } else {
    banner = `Snowball saves you <strong>${fmtUSD(-saved)}</strong> here (rare, but possible with lopsided balances) and gets quick wins sooner.`;
  }
  $('#winnerBanner').innerHTML = banner;

  // Stat cards
  const shown = saved >= 0 ? ava : snow;
  $('#statDebtFree').textContent = snow.unable && ava.unable ? '—' : monthName(shown.debtFreeDate);
  $('#statMonths').textContent = snow.unable && ava.unable ? '' : `${shown.months} months (${Math.floor(shown.months / 12)}y ${shown.months % 12}m)`;
  $('#statIntSnowball').textContent = snow.unable ? 'never' : fmtUSD(snow.totalInterest);
  $('#statIntAvalanche').textContent = ava.unable ? 'never' : fmtUSD(ava.totalInterest);
  $('#statTotalDebt1').textContent = fmtUSD(totalDebt);
  $('#statTotalDebt2').textContent = fmtUSD(totalDebt);
  $('#statSaved').textContent = Math.abs(saved) < 1 ? '$0' : fmtUSD(Math.abs(saved));
  $('#statSavedNote').textContent = saved >= 0 ? 'vs. Snowball (Avalanche method)' : 'vs. Avalanche (Snowball method)';

  // Payoff order lists
  const fillOrder = (id, sim, cssClass) => {
    const ol = $(id);
    ol.innerHTML = '';
    for (const p of sim.payoffOrder) {
      const li = document.createElement('li');
      const m = sim.monthly[p.month - 1];
      li.innerHTML = `<strong>${escapeHTML(p.name)}</strong> — month ${p.month} <span class="muted">(${m ? monthName(m.date) : ''})</span>`;
      ol.appendChild(li);
    }
    if (!sim.payoffOrder.length) ol.innerHTML = '<li>Nothing to pay off.</li>';
  };
  fillOrder('#snowballOrder', snow);
  fillOrder('#avalancheOrder', ava);

  // Schedule tables
  const fillTable = (id, sim) => {
    const tb = $(`${id} tbody`);
    tb.innerHTML = '';
    for (const row of sim.monthly) {
      if (row.month % 3 === 0 || row.paidOff.length || row.month <= 3 || row.month === sim.months) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${row.month} · ${monthName(row.date)}</td><td>${row.paidOff.length ? '✔ ' + row.paidOff.map(escapeHTML).join(', ') : '—'}</td><td>${fmtUSD2(row.totalBal)}</td>`;
        tb.appendChild(tr);
      }
    }
  };
  fillTable('#snowballTable', snow);
  fillTable('#avalancheTable', ava);

  drawChart(snow, ava, totalDebt);
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const escapeHTML = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function drawChart(snow, ava, totalDebt) {
  const svg = $('#balanceChart');
  const W = 920, H = 260, padL = 56, padR = 12, padT = 14, padB = 34;
  const maxY = Math.max(totalDebt, 1);
  const maxMonth = Math.max(snow.months, ava.months, 1);
  const x = m => padL + (m - 1) / Math.max(maxMonth - 1, 1) * (W - padL - padR);
  const y = v => padT + (1 - v / maxY) * (H - padT - padB);
  const pathFor = sim => sim.monthly.map((r, i) => `${i ? 'L' : 'M'}${x(r.month).toFixed(1)},${y(r.totalBal).toFixed(1)}`).join(' ');

  // gridlines + labels
  let grid = '';
  for (let g = 0; g <= 4; g++) {
    const v = maxY * g / 4, yy = y(v);
    grid += `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="#eee7db" stroke-width="1"/>`;
    grid += `<text x="${padL - 8}" y="${yy + 4}" font-size="11" fill="#78716c" text-anchor="end">${fmtUSD(v)}</text>`;
  }
  // x ticks — about 7 evenly spaced labels
  const tickStep = Math.max(1, Math.floor(maxMonth / 7));
  for (let m = 1; m <= maxMonth; m += tickStep) {
    grid += `<text x="${x(m)}" y="${H - 10}" font-size="11" fill="#78716c" text-anchor="middle">mo ${m}</text>`;
  }

  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `${grid}
    <path d="${pathFor(snow)}" fill="none" stroke="#b45309" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="${pathFor(ava)}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round" stroke-dasharray="1 0"/>`;
}

// ---------- wiring ----------
$('#addRowBtn').addEventListener('click', () => addRow());
$('#clearBtn').addEventListener('click', () => { tbody.innerHTML = ''; addRow(); $('#results').hidden = true; });
$('#sampleBtn').addEventListener('click', () => {
  tbody.innerHTML = '';
  addRow('Visa — Chase Freedom', 4200, 24.99, 105);
  addRow('Medical bill', 1500, 0, 75);
  addRow('Car loan', 11500, 8.9, 275);
  addRow('Student loan', 18500, 5.4, 210);
  addRow('Store card — Best Buy', 800, 28.5, 40);
  $('#extraPayment').value = 250;
  $('#calcBtn').click();
});
$('#calcBtn').addEventListener('click', () => {
  const err = $('#errorMsg');
  err.hidden = true;
  const debts = readDebts().filter(d => !isNaN(d.balance));
  const extra = parseFloat($('#extraPayment').value) || 0;
  const problem = validate(debts, extra);
  if (problem) { err.textContent = problem; err.hidden = false; $('#results').hidden = true; return; }
  renderResults(debts, extra);
});
$('#printBtn').addEventListener('click', () => window.print());
$('#saveBtn').addEventListener('click', () => {
  const debts = readDebts();
  localStorage.setItem('payoffpath-debts', JSON.stringify(debts));
  localStorage.setItem('payoffpath-extra', $('#extraPayment').value);
  $('#saveBtn').textContent = 'Saved ✔';
  setTimeout(() => ($('#saveBtn').textContent = 'Save my numbers'), 1600);
});

// Restore saved numbers (or start with three blank rows)
(function init() {
  let restored = false;
  try {
    const saved = JSON.parse(localStorage.getItem('payoffpath-debts') || '[]');
    if (saved.length) {
      for (const d of saved) addRow(d.name, d.balance, d.apr, d.min);
      $('#extraPayment').value = localStorage.getItem('payoffpath-extra') || 200;
      restored = true;
    }
  } catch { /* ignore corrupt storage */ }
  if (!restored) { addRow(); addRow(); addRow(); }
})();
