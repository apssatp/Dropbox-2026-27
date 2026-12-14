import {mkdir,cp,copyFile} from 'node:fs/promises';
await mkdir('dist/vendor/fontawesome',{recursive:true});
await cp('public','dist',{recursive:true});
for(const [from,to] of [['node_modules/chart.js/dist/chart.umd.js','dist/vendor/chart.umd.js'],['node_modules/exceljs/dist/exceljs.min.js','dist/vendor/exceljs.min.js'],['node_modules/jspdf/dist/jspdf.umd.min.js','dist/vendor/jspdf.umd.min.js']])await copyFile(from,to);
await cp('node_modules/@fortawesome/fontawesome-free/css','dist/vendor/fontawesome/css',{recursive:true});
await cp('node_modules/@fortawesome/fontawesome-free/webfonts','dist/vendor/fontawesome/webfonts',{recursive:true});
console.log('Built dist with self-hosted Chart.js, Font Awesome, ExcelJS and jsPDF.');
