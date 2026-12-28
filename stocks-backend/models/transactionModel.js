module.exports = (sequelize, DataTypes) => {
  const Transaction = sequelize.define(
    'Transaction',
    {
      transaction_id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      buy_fee: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      sell_fee: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      execution_key: { type: DataTypes.STRING, allowNull: false, unique: true },
      realized_pl: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      stock_symbol: {
        // ✅ Add this field to store the stock symbol
        type: DataTypes.STRING,
        allowNull: false,
      },
      buy_order_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: 'Orders',
          key: 'order_id',
        },
      },
      sell_order_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: 'Orders',
          key: 'order_id',
        },
      },
      buy_user_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: 'Users',
          key: 'id',
        },
      },
      sell_user_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: 'Users',
          key: 'id',
        },
      },
      quantity: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      price: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
      },
      total_value: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false, // Calculated as quantity * price
      },
      type: {
        type: DataTypes.ENUM('limit', 'market'),
        allowNull: false,
        defaultValue: 'market',
      },
      status: {
        type: DataTypes.ENUM('processing', 'completed', 'failed'),
        allowNull: false,
        defaultValue: 'processing', // Initial status set to processing
      },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      updated_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      indexes: [
        { fields: ['stock_symbol', 'created_at'] },
        { fields: ['buy_user_id'] },
        { fields: ['sell_user_id'] },
      ],
    },
  );

  // Define relationships
  Transaction.associate = function (models) {
    Transaction.belongsTo(models.Order, {
      foreignKey: 'buy_order_id',
      as: 'BuyOrder',
    });
    Transaction.belongsTo(models.Order, {
      foreignKey: 'sell_order_id',
      as: 'SellOrder',
    });
    Transaction.belongsTo(models.User, {
      foreignKey: 'buy_user_id',
      as: 'BuyUser',
    });
    Transaction.belongsTo(models.User, {
      foreignKey: 'sell_user_id',
      as: 'SellUser',
    });
  };

  return Transaction;
};
