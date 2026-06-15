require('dotenv').config();

// ⚡ Injection des modifications du runtime (Patch des logs)
require('./core/utils/runtime');

const config = require('./config.json');
const FocalApp = require('./core/FocalApp');

const app = new FocalApp(config);
app.start();