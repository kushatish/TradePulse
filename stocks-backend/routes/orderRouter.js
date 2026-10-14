const router = require('express').Router();
const c = require('../controllers/orderController');
router.use(require('../middlewares/requireAuth').protect);
router.post('/place-order', c.placeOrder);
router.post('/:id/cancel', c.cancelOrder);
router.get('/:status', c.getOrderofUser);
module.exports = router;
