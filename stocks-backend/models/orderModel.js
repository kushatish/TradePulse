module.exports = (sequelize, DataTypes) => {
  const Order = sequelize.define(
    'Order',
    {
      fee_bps: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
      arrival_sequence: { type: DataTypes.BIGINT },
      time_in_force: DataTypes.STRING,
      stop_price: DataTypes.DECIMAL(15, 2),
      activated_at: DataTypes.DATE,
      trail_percent: DataTypes.DECIMAL(6, 2),
      trail_peak: DataTypes.DECIMAL(15, 2),
      order_id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      stock_symbol: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      user: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: 'Users',
          key: 'id',
        },
      },
      price: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: true, // Can be null for market orders
      },
      idempotency_key: { type: DataTypes.STRING(80), allowNull: false },
      reservation_price: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      reserved_value: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      average_price: { type: DataTypes.DECIMAL(15, 2), allowNull: true },
      quantity: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      order_type: {
        type: DataTypes.ENUM('buy', 'sell'),
        allowNull: false,
      },
      order_mode: {
        type: DataTypes.ENUM('market', 'limit'),
        allowNull: false,
      },
      total_value: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: true, // Calculated later for market orders
      },
      status: {
        type: DataTypes.ENUM('pending', 'partially_filled', 'completed', 'cancelled'),
        allowNull: false,
        defaultValue: 'pending',
      },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      matched_order_id: {
        type: DataTypes.ARRAY(DataTypes.UUID),
        allowNull: true,
      },
      fees: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: true,
        defaultValue: 0.0,
      },
      filled_quantity: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      remaining_quantity: {
        type: DataTypes.VIRTUAL,
        get() {
          return this.quantity - this.filled_quantity;
        },
      },
      execution_time: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      indexes: [
        { unique: true, fields: ['user', 'idempotency_key'] },
        { fields: ['stock_symbol', 'status', 'order_type'] },
        { fields: ['user', 'status', 'created_at'] },
      ],
    },
  );

  return Order;
};
