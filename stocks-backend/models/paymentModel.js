module.exports = (sequelize, DataTypes) => {
  const Payment = sequelize.define('Payment', {
    payment_id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: 'Users',
        key: 'id',
      },
    },
    demat_account_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: 'DematAccounts',
        key: 'account_id',
      },
    },
    stripe_payment_id: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    webhook_event_id: { type: DataTypes.STRING, allowNull: true },
    amount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
    },
    //Update after every webhook event
    status: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'payment_intent.created',
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  });

  return Payment;
};
