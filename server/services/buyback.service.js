const prisma = require("../prisma/prisma");

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// ── BuyBack Number Generator ──────────────────────────────────
async function generateBuybackNo(tx) {
  const last = await tx.buyBack.findFirst({ orderBy: { id: "desc" } });
  if (!last || !last.buybackNo) return "BB-0001";

  const parsed = parseInt(last.buybackNo.split("-")[1], 10);
  const lastNumber = Number.isNaN(parsed) ? 0 : parsed;

  return `BB-${String(lastNumber + 1).padStart(4, "0")}`;
}

// ── Create BuyBack ────────────────────────────────────────────
async function createBuyBack(data) {
  // Validate required fields
  if (!data.sellerName || !data.sellerName.trim()) {
    throw new Error("Seller Name is required");
  }
  if (!data.brand || !data.brand.trim()) throw new Error("Brand is required");
  if (!data.model || !data.model.trim()) throw new Error("Model is required");
  if (data.buybackPrice == null || Number(data.buybackPrice) < 0) {
    throw new Error("Buyback price must be >= 0");
  }

  const MAX_RETRIES = 5;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const buybackNo = await generateBuybackNo(tx);

        const buyback = await tx.buyBack.create({
          data: {
            buybackNo,
            buybackDate: new Date(data.buybackDate || Date.now()),
            sellerName: data.sellerName.trim(),
            sellerMobile: data.sellerMobile ? data.sellerMobile.trim() : null,
            sellerEmail: data.sellerEmail ? data.sellerEmail.trim() : null,
            sellerAddress: data.sellerAddress ? data.sellerAddress.trim() : null,
            sellerAadhar: data.sellerAadhar ? data.sellerAadhar.trim() : null,
            brand: data.brand.trim(),
            model: data.model.trim(),
            variant: data.variant || null,
            imei1: data.imei1 || null,
            imei2: data.imei2 || null,
            serialNumber: data.serialNumber || null,
            storage: data.storage || null,
            ram: data.ram || null,
            color: data.color || null,
            condition: data.condition || null,
            batteryHealth: data.batteryHealth || null,
            accessories: data.accessories || null,
            visibleDamage: data.visibleDamage || null,
            warrantyInfo: data.warrantyInfo || null,
            description: data.description || null,
            buybackPrice: round2(Number(data.buybackPrice)),
            status: "AVAILABLE",
          },
        });

        return buyback;
      });
    } catch (err) {
      const isDuplicate =
        err.code === "P2002" && err.meta?.target?.includes?.("buybackNo");
      if (!isDuplicate || attempt === MAX_RETRIES - 1) {
        throw err;
      }
    }
  }
}

// ── Get All BuyBacks (with filters) ───────────────────────────
async function getAllBuyBacks(filters = {}) {
  const where = {};

  if (filters.status) {
    where.status = filters.status;
  }

  if (filters.search) {
    const q = filters.search;
    where.OR = [
      { buybackNo: { contains: q } },
      { brand: { contains: q } },
      { model: { contains: q } },
      { imei1: { contains: q } },
      { imei2: { contains: q } },
      { serialNumber: { contains: q } },
      { sellerName: { contains: q } },
      { sellerMobile: { contains: q } },
      { buyerName: { contains: q } },
      { buyerMobile: { contains: q } },
    ];
  }

  if (filters.brand) {
    where.brand = { contains: filters.brand };
  }

  if (filters.model) {
    where.model = { contains: filters.model };
  }

  if (filters.imei) {
    where.OR = [
      { imei1: { contains: filters.imei } },
      { imei2: { contains: filters.imei } },
    ];
  }

  if (filters.fromDate || filters.toDate) {
    where.buybackDate = {};
    if (filters.fromDate) {
      where.buybackDate.gte = new Date(filters.fromDate);
    }
    if (filters.toDate) {
      const to = new Date(filters.toDate);
      to.setHours(23, 59, 59, 999);
      where.buybackDate.lte = to;
    }
  }

  return await prisma.buyBack.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });
}

// ── Get BuyBack By ID ─────────────────────────────────────────
async function getBuyBackById(id) {
  return await prisma.buyBack.findUnique({
    where: { id },
  });
}

// ── Update BuyBack ────────────────────────────────────────────
async function updateBuyBack(id, data) {
  return await prisma.$transaction(async (tx) => {
    const existing = await tx.buyBack.findUnique({ where: { id } });
    if (!existing) throw new Error("BuyBack record not found");
    if (existing.status !== "AVAILABLE") {
      throw new Error(
        `Cannot edit a BuyBack with status "${existing.status}". Only AVAILABLE records can be edited.`
      );
    }

    if (data.sellerName !== undefined && (!data.sellerName || !data.sellerName.trim())) {
      throw new Error("Seller Name cannot be empty");
    }

    if (data.buybackPrice != null && Number(data.buybackPrice) < 0) {
      throw new Error("Buyback price must be >= 0");
    }

    const updateData = {};
    if (data.buybackDate) updateData.buybackDate = new Date(data.buybackDate);
    if (data.sellerName) updateData.sellerName = data.sellerName.trim();
    if (data.sellerMobile !== undefined) updateData.sellerMobile = data.sellerMobile ? data.sellerMobile.trim() : null;
    if (data.sellerEmail !== undefined) updateData.sellerEmail = data.sellerEmail ? data.sellerEmail.trim() : null;
    if (data.sellerAddress !== undefined) updateData.sellerAddress = data.sellerAddress ? data.sellerAddress.trim() : null;
    if (data.sellerAadhar !== undefined) updateData.sellerAadhar = data.sellerAadhar ? data.sellerAadhar.trim() : null;

    if (data.brand) updateData.brand = data.brand.trim();
    if (data.model) updateData.model = data.model.trim();
    if (data.variant !== undefined) updateData.variant = data.variant || null;
    if (data.imei1 !== undefined) updateData.imei1 = data.imei1 || null;
    if (data.imei2 !== undefined) updateData.imei2 = data.imei2 || null;
    if (data.serialNumber !== undefined) updateData.serialNumber = data.serialNumber || null;
    if (data.storage !== undefined) updateData.storage = data.storage || null;
    if (data.ram !== undefined) updateData.ram = data.ram || null;
    if (data.color !== undefined) updateData.color = data.color || null;
    if (data.condition !== undefined) updateData.condition = data.condition || null;
    if (data.batteryHealth !== undefined) updateData.batteryHealth = data.batteryHealth || null;
    if (data.accessories !== undefined) updateData.accessories = data.accessories || null;
    if (data.visibleDamage !== undefined) updateData.visibleDamage = data.visibleDamage || null;
    if (data.warrantyInfo !== undefined) updateData.warrantyInfo = data.warrantyInfo || null;
    if (data.description !== undefined) updateData.description = data.description || null;
    if (data.buybackPrice != null) updateData.buybackPrice = round2(Number(data.buybackPrice));

    return await tx.buyBack.update({
      where: { id },
      data: updateData,
    });
  });
}

// ── Sell BuyBack Phone ────────────────────────────────────────
async function sellBuyBack(id, data) {
  if (!data.buyerName || !data.buyerName.trim()) {
    throw new Error("Buyer Name is required");
  }
  if (data.salePrice == null || Number(data.salePrice) < 0) {
    throw new Error("Sale price must be >= 0");
  }

  return await prisma.$transaction(async (tx) => {
    // 1. Verify buyback exists and is AVAILABLE
    const buyback = await tx.buyBack.findUnique({ where: { id } });
    if (!buyback) throw new Error("BuyBack record not found");
    if (buyback.status === "SOLD") {
      throw new Error("This phone has already been sold");
    }
    if (buyback.status === "CANCELLED") {
      throw new Error("Cannot sell a cancelled BuyBack");
    }
    if (buyback.status !== "AVAILABLE") {
      throw new Error(`Cannot sell a BuyBack with status "${buyback.status}"`);
    }

    // 2. Calculate profit/loss server-side
    const salePrice = round2(Number(data.salePrice));
    const discount = round2(Number(data.discount || 0));
    const effectiveSalePrice = round2(salePrice - discount);
    const buybackPrice = buyback.buybackPrice;

    const profitLoss = round2(effectiveSalePrice - buybackPrice);
    const profitLossPercent =
      buybackPrice > 0
        ? round2(((effectiveSalePrice - buybackPrice) / buybackPrice) * 100)
        : 0;

    // 3. Update the buyback record atomically
    const updated = await tx.buyBack.update({
      where: { id },
      data: {
        status: "SOLD",
        buyerName: data.buyerName.trim(),
        buyerMobile: data.buyerMobile ? data.buyerMobile.trim() : null,
        buyerEmail: data.buyerEmail ? data.buyerEmail.trim() : null,
        buyerAddress: data.buyerAddress ? data.buyerAddress.trim() : null,
        buyerAadhar: data.buyerAadhar ? data.buyerAadhar.trim() : null,
        salePrice,
        saleDate: new Date(data.saleDate || Date.now()),
        salePaymentMode: data.salePaymentMode || null,
        saleRemarks: data.saleRemarks || null,
        discount,
        profitLoss,
        profitLossPercent,
      },
    });

    return updated;
  });
}

// ── Cancel BuyBack ────────────────────────────────────────────
async function cancelBuyBack(id) {
  return await prisma.$transaction(async (tx) => {
    const buyback = await tx.buyBack.findUnique({ where: { id } });
    if (!buyback) throw new Error("BuyBack record not found");
    if (buyback.status === "SOLD") {
      throw new Error("Cannot cancel a BuyBack that has already been sold");
    }
    if (buyback.status === "CANCELLED") {
      throw new Error("This BuyBack is already cancelled");
    }

    return await tx.buyBack.update({
      where: { id },
      data: { status: "CANCELLED" },
    });
  });
}

// ── Dashboard Summary ─────────────────────────────────────────
async function getSummary() {
  const [all, available, sold, cancelled] = await Promise.all([
    prisma.buyBack.findMany(),
    prisma.buyBack.count({ where: { status: "AVAILABLE" } }),
    prisma.buyBack.count({ where: { status: "SOLD" } }),
    prisma.buyBack.count({ where: { status: "CANCELLED" } }),
  ]);

  let totalBuybackCost = 0;
  let totalSalesRevenue = 0;
  let totalProfit = 0;
  let totalLoss = 0;

  for (const bb of all) {
    totalBuybackCost += bb.buybackPrice || 0;

    if (bb.status === "SOLD" && bb.salePrice != null) {
      totalSalesRevenue += bb.salePrice - (bb.discount || 0);
      const pl = bb.profitLoss || 0;
      if (pl >= 0) totalProfit += pl;
      else totalLoss += Math.abs(pl);
    }
  }

  return {
    totalBuyBacks: all.length,
    available,
    sold,
    cancelled,
    totalBuybackCost: round2(totalBuybackCost),
    totalSalesRevenue: round2(totalSalesRevenue),
    totalProfit: round2(totalProfit),
    totalLoss: round2(totalLoss),
    netProfitLoss: round2(totalProfit - totalLoss),
  };
}

module.exports = {
  createBuyBack,
  getAllBuyBacks,
  getBuyBackById,
  updateBuyBack,
  sellBuyBack,
  cancelBuyBack,
  getSummary,
};
