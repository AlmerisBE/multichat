require('dotenv').config();
require('./core/utils/runtime');

const config = require('./config.json');
const FocalApp = require('./core/FocalApp');
const watchdog = require('./core/utils/Watchdog');

// ⚡ Lancement de la sonde autonome
watchdog.start();

const app = new FocalApp(config);
app.start();