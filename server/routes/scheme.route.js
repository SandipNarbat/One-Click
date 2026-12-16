const express = require("express");
const c = require("../controllers/scheme.controller");

const router = express.Router();

router.get("/", c.list);
router.post("/", c.create);
router.get("/:id/tracker", c.tracker);
router.post("/:id/duplicate", c.duplicate);
router.put("/:id/gate", c.gate);
router.put("/:id/model-price", c.modelPrice);
router.get("/:id", c.getOne);
router.put("/:id", c.update);
router.delete("/:id", c.remove);

module.exports = router;