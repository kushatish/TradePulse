module.exports = (transaction, source) =>
  require('./db').sequelize.query("SELECT set_config('tp.source',:source,true)", {
    transaction,
    replacements: { source },
  });
