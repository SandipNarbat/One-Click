// scripts/backfill_sale_payments.js
// One-time fix for sales saved before payment tracking existed, or saved by
// the old sale.service.js. Run AFTER the paidAmount/balanceAmount/
// paymentStatus migration and AFTER deploying the new sale.service.js.
//
//   node scripts/backfill_sale_payments.js          -> dry run, prints changes
//   node scripts/backfill_sale_payments.js --apply  -> writes changes
//
// Back up the database before running with --apply.

const prisma = require("../prisma/prisma");

const APPLY = process.argv.includes("--apply");
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

async function activeInstalments(tx, saleId) {
  const payments = await tx.customerPayment.findMany({
    where: { status: "ACTIVE", items: { some: { saleId } } },
    include: { items: true },
  });
  return round2(
    payments.flatMap((p) => p.items)
      .filter((i) => i.saleId === saleId)
      .reduce((a, i) => a + Number(i.allocatedAmount || 0), 0)
  );
}

async function returnsTotal(tx, saleId) {
  const rows = await tx.saleReturn.findMany({
    where: { saleId, status: { not: "CANCELLED" } },
    select: { netAmount: true },
  });
  return round2(rows.reduce((a, r) => a + Number(r.netAmount || 0), 0));
}

async function main() {
  const sales = await prisma.sale.findMany({ orderBy: { id: "asc" } });
  let changed = 0;
  const warnings = [];

  for (const sale of sales) {
    await prisma.$transaction(async (tx) => {
      const grandTotal = round2(sale.grandTotal);
      const isCredit = sale.paymentType === "Credit";
      const instalments = await activeInstalments(tx, sale.id);
      const returns = await returnsTotal(tx, sale.id);

      let paidAmount;
      let downPayment = 0;
      if (isCredit) {
        downPayment = round2(Number(sale.cashCollected) || 0);
        paidAmount = round2(downPayment + instalments);
        if (!sale.customerId) warnings.push(`${sale.invoiceNo}: Credit sale with no customer — fix manually`);
      } else {
        paidAmount = grandTotal;
        if (instalments > 0) {
          warnings.push(`${sale.invoiceNo}: ${sale.paymentType} sale has ₹${instalments} of Customer Payments allocated — check manually`);
        }
      }

      // Non-credit sales are settled at the counter; any return on them is
      // settled by the sale return itself (refund / credit note), so the
      // bill's own balance is simply 0. Only Credit sales carry a balance.
      let balanceAmount = isCredit ? round2(grandTotal - returns - paidAmount) : 0;
      if (balanceAmount < 0) {
        warnings.push(`${sale.invoiceNo}: Credit sale — returns + payments exceed the bill by ₹${-balanceAmount} (customer is owed a refund)`);
        balanceAmount = 0;
      }
      const paymentStatus = balanceAmount <= 0 ? "PAID" : paidAmount > 0 ? "PARTIAL" : "PENDING";

      const headerChanged =
        round2(sale.paidAmount) !== paidAmount ||
        round2(sale.balanceAmount) !== balanceAmount ||
        sale.paymentStatus !== paymentStatus;

      const existingLedger = await tx.customerLedger.findMany({
        where: { referenceId: sale.id, voucherType: { in: ["SALE", "SALE_RECEIPT"] } },
      });
      const wantLedger = isCredit && sale.customerId;
      const ledgerOk = wantLedger
        ? existingLedger.length === (downPayment > 0 ? 2 : 1) &&
          existingLedger.some((l) => l.voucherType === "SALE" && round2(l.debit) === grandTotal && l.customerId === sale.customerId) &&
          (downPayment === 0 ||
            existingLedger.some((l) => l.voucherType === "SALE_RECEIPT" && round2(l.credit) === downPayment))
        : existingLedger.length === 0;

      if (!headerChanged && ledgerOk) return;
      changed++;
      console.log(
        `${sale.invoiceNo} [${sale.paymentType}] paid ${sale.paidAmount}→${paidAmount}, ` +
        `balance ${sale.balanceAmount}→${balanceAmount}, ${sale.paymentStatus}→${paymentStatus}` +
        (ledgerOk ? "" : " | ledger rebuilt")
      );
      if (!APPLY) return;

      await tx.sale.update({
        where: { id: sale.id },
        data: { paidAmount, balanceAmount, paymentStatus },
      });

      if (!ledgerOk) {
        await tx.customerLedger.deleteMany({
          where: { referenceId: sale.id, voucherType: { in: ["SALE", "SALE_RECEIPT"] } },
        });
        if (wantLedger) {
          await tx.customerLedger.create({
            data: {
              customerId: sale.customerId,
              date: sale.invoiceDate,
              voucherNo: sale.invoiceNo,
              voucherType: "SALE",
              referenceId: sale.id,
              debit: grandTotal,
              credit: 0,
              particulars: `No. ${sale.invoiceNo} Rs.${grandTotal}\nTo Sales Account`,
              remarks: null,
            },
          });
          if (downPayment > 0) {
            await tx.customerLedger.create({
              data: {
                customerId: sale.customerId,
                date: sale.invoiceDate,
                voucherNo: sale.invoiceNo,
                voucherType: "SALE_RECEIPT",
                referenceId: sale.id,
                debit: 0,
                credit: downPayment,
                particulars: `Down payment against ${sale.invoiceNo}\nBy Cash`,
                remarks: null,
              },
            });
          }
        }
      }
    });
  }

  console.log(`\n${changed} sale(s) ${APPLY ? "fixed" : "would change"} out of ${sales.length}.`);
  if (warnings.length) console.log("\nCheck manually:\n  " + warnings.join("\n  "));
  if (!APPLY) console.log("\nDry run only. Re-run with --apply to write.");
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
