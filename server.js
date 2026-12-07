// Aura Clinic: static site + persistent JSON API for Render
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'aura-data.json');
const ADMIN_PIN = process.env.ADMIN_PIN || '2468';
const sessions = new Map();
const TYPES = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon'};

const defaults = {
  b: [], sv: [
    ["01 / Эстетика и уходы", "Глубокое очищение", "Ультразвуковая чистка лица + механическая чистка лица + альгинатная маска.", "2 000 ₽"],
    ["02 / Карбокситерапия", "Карбокситерапия", "Безинъекционная карбокситерапия. Маска по показаниям: мультипептидная сыворотка с гиалуроновой кислотой, омолаживающая маска с витамином C, альгинатная маска, восстанавливающая маска с алоэ или с ламинарией.", "3 500 ₽"],
    ["03 / Инъекционная косметология", "Биоревитализация", "Процедура для интенсивного увлажнения кожи. Возможность проведения определяется после консультации.", "2 000 – 7 000 ₽"],
    ["04 / Инъекционная косметология", "Мезотерапия лица", "Коктейль подбирается по показаниям.", "от 5 000 ₽"],
    ["05 / Инъекционная косметология", "Ботулинотерапия", "Стоимость указана за 1 единицу. Зоны: лоб, межбровье, глаза, носогубка.", "200 ₽ / 1 ед."],
    ["06 / Инъекционная косметология", "Липолитик для лица", "Инъекционная процедура для лица.", "от 4 000 ₽"],
    ["07 / Инъекционная косметология", "Липолитик для тела", "Инъекционная процедура для тела.", "от 5 000 ₽"],
    ["08 / Аппаратная косметология", "RF-лифтинг", "Омоложение и лифтинг. Сертифицированный мощный аппарат: лицо, шея, грудь.", "12 000 ₽"]
  ],
  c: {addr:'г. Новосибирск, ул. Ленина, 1',hours:'Ежедневно, 10:00–21:00',phone:'+7 (383) 000-00-00',tg:'@aura_nsk',hidden:[],tx:{},th:{},pin:'2468'},
  sl: [], rv: []
};
function clone(x){return JSON.parse(JSON.stringify(x));}
function load(){
  try { const x=JSON.parse(fs.readFileSync(DB_FILE,'utf8')); return {...clone(defaults),...x,c:{...clone(defaults.c),...(x.c||{})}}; }
  catch { return clone(defaults); }
}
let db = load();
// Одноразово заменяем список услуг на актуальный прайс (дальнейшие правки через админку сохраняются)
if((db.c||{}).plv!=='price-1'){ db.sv=clone(defaults.sv); db.c.plv='price-1'; try{persist();}catch(e){console.error('persist failed',e.message);} }
if(!db.sl || !db.sl.length){
  const now=new Date();
  for(let i=0;i<21;i++){
    const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()+i);
    const date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    for(let h=10;h<=20;h++) if((d.getDate()*7+h*3)%5!==0) db.sl.push(date+' '+String(h).padStart(2,'0')+':00');
  }
  persist();
}
function persist(){ fs.mkdirSync(DATA_DIR,{recursive:true}); fs.writeFileSync(DB_FILE,JSON.stringify(db,null,2)); }
function send(res,status,obj,extra={}){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...extra});res.end(JSON.stringify(obj));}
function readBody(req){return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>1e6){reject(new Error('too_large'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'));}catch{reject(new Error('bad_json'));}});req.on('error',reject);});}
function cookie(req,name){const raw=req.headers.cookie||'';const m=raw.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));return m?decodeURIComponent(m.slice(name.length+1)):'';}
function authorized(req){const token=cookie(req,'aura_admin');return !!token&&sessions.has(token);}
function publicState(){return {sv:db.sv,c:db.c,sl:db.sl,rv:db.rv.filter(r=>r.st==='ok')};}
const server=http.createServer(async(req,res)=>{
  const pathname=decodeURIComponent((req.url||'/').split('?')[0]);
  if(pathname==='/health'){res.writeHead(200);return res.end('ok');}
  if(pathname.startsWith('/api/')){
    try{
      if(req.method==='GET'&&pathname==='/api/public') return send(res,200,publicState());
      if(req.method==='POST'&&pathname==='/api/login'){
        const body=await readBody(req);
        if(String(body.pin||'')!==ADMIN_PIN) return send(res,401,{error:'Неверный код доступа'});
        const token=crypto.randomBytes(32).toString('hex');sessions.set(token,true);
        return send(res,200,{ok:true},{'set-cookie':`aura_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`});
      }
      if(req.method==='POST'&&pathname==='/api/logout'){
        const token=cookie(req,'aura_admin');sessions.delete(token);
        return send(res,200,{ok:true},{'set-cookie':'aura_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'});
      }
      if(req.method==='GET'&&pathname==='/api/admin/state'){
        if(!authorized(req)) return send(res,401,{error:'Требуется вход'});
        return send(res,200,db);
      }
      if(req.method==='PUT'&&pathname==='/api/admin/state'){
        if(!authorized(req)) return send(res,401,{error:'Требуется вход'});
        const x=await readBody(req);
        if(!Array.isArray(x.b)||!Array.isArray(x.sv)||!Array.isArray(x.sl)||!Array.isArray(x.rv)||!x.c||typeof x.c!=='object') return send(res,400,{error:'Некорректные данные'});
        db={b:x.b,sv:x.sv,c:{...db.c,...x.c,pin:undefined},sl:x.sl,rv:x.rv};
        persist(); return send(res,200,{ok:true});
      }
      if(req.method==='POST'&&pathname==='/api/bookings'){
        const x=await readBody(req);
        if(!x.name||String(x.name).trim().length<2||!x.phone||String(x.phone).replace(/\D/g,'').length<7||!x.svc||!x.date||!x.time) return send(res,400,{error:'Проверьте заполнение формы'});
        if(db.b.some(b=>b.date===x.date&&b.time===x.time&&b.st!=='no')) return send(res,409,{error:'Это время уже занято. Выберите другое'});
        const item={id:Date.now(),svc:String(x.svc).slice(0,120),date:String(x.date),time:String(x.time),name:String(x.name).trim().slice(0,50),phone:String(x.phone).trim().slice(0,24),msg:String(x.msg||'').trim().slice(0,400),st:'new'};
        db.b.push(item);persist();return send(res,201,{ok:true});
      }
      if(req.method==='POST'&&pathname==='/api/reviews'){
        const x=await readBody(req);
        if(!x.name||String(x.name).trim().length<2||!x.text||String(x.text).trim().length<5) return send(res,400,{error:'Заполните имя и отзыв'});
        const item={id:Date.now(),name:String(x.name).trim().slice(0,50),rating:Math.max(1,Math.min(5,Number(x.rating)||5)),text:String(x.text).trim().slice(0,1000),st:'pending',at:Date.now()};
        db.rv.push(item);persist();return send(res,201,{ok:true});
      }
      return send(res,404,{error:'API route not found'});
    }catch(e){return send(res,e.message==='bad_json'?400:500,{error:e.message==='bad_json'?'Некорректный JSON':'Ошибка сервера'});}
  }
  const isAdmin=pathname.replace(/\/+$/,'')==='/admin';
  const file=path.resolve(ROOT,pathname==='/'||isAdmin? 'index.html':'.'+pathname);
  if(!file.startsWith(path.resolve(ROOT)+path.sep)&&file!==path.join(ROOT,'index.html')){res.writeHead(403);return res.end();}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end('Not found');}
    res.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});res.end(data);});
});
server.listen(PORT,()=>console.log('Aura Clinic listening on '+PORT));
