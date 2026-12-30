require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const db = new Database(process.env.DB_FILE || "store.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL,
 price INTEGER NOT NULL, image TEXT DEFAULT '', description TEXT DEFAULT '',
 active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer TEXT NOT NULL, phone TEXT NOT NULL,
 address TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL,
 status TEXT DEFAULT 'New', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);
if (db.prepare("SELECT COUNT(*) n FROM products").get().n === 0) {
 const add = db.prepare("INSERT INTO products(name,category,price,image,description) VALUES(?,?,?,?,?)");
 [
  ["Everyday Oversized Tee","Men",499,"","Comfortable everyday style."],
  ["Classic Casual Shirt","Men",799,"","A versatile casual shirt."],
  ["Minimal Tote Bag","Accessories",349,"","Simple everyday carry."],
  ["Women's Relaxed Top","Women",599,"","Easy everyday styling."]
 ].forEach(p => add.run(...p));
}
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"100kb"}));
app.use(express.urlencoded({extended:false}));
app.use(session({
 secret: process.env.SESSION_SECRET || "development-only-change-me",
 resave:false, saveUninitialized:false,
 cookie:{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:8*60*60*1000}
}));
app.use("/api/admin/login", rateLimit({windowMs:15*60*1000, limit:8}));
app.use(express.static(path.join(__dirname,"public")));

const admin = (req,res,next) => req.session && req.session.admin ? next() : res.status(401).json({error:"Admin login required"});
app.get("/api/products",(req,res)=>res.json(db.prepare("SELECT * FROM products WHERE active=1 ORDER BY id DESC").all()));
app.post("/api/orders",(req,res)=>{
 const {customer,phone,address,items}=req.body||{};
 if(!customer?.trim() || !/^[0-9+\-\s]{8,16}$/.test(phone||"") || !address?.trim() || !Array.isArray(items) || !items.length)
  return res.status(400).json({error:"Please enter valid customer, phone, address and cart details."});
 let total=0, normalized=[];
 for(const item of items){
  const product=db.prepare("SELECT id,name,price,active FROM products WHERE id=?").get(Number(item.id));
  const qty=Number(item.qty);
  if(!product || !product.active || !Number.isInteger(qty) || qty<1 || qty>20) return res.status(400).json({error:"A product or quantity is invalid."});
  total += product.price*qty; normalized.push({id:product.id,name:product.name,price:product.price,qty});
 }
 const info=db.prepare("INSERT INTO orders(customer,phone,address,items,total) VALUES(?,?,?,?,?)")
  .run(customer.trim(),phone.trim(),address.trim(),JSON.stringify(normalized),total);
 res.status(201).json({ok:true,orderId:info.lastInsertRowid,total});
});
app.post("/api/admin/login",(req,res)=>{
 const ok=(req.body.username===process.env.ADMIN_USERNAME && req.body.password===process.env.ADMIN_PASSWORD &&
  process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD!=="change-this-before-launch");
 if(!ok) return res.status(401).json({error:"Login failed. Set admin credentials in .env first."});
 req.session.regenerate(err=>{if(err)return res.status(500).json({error:"Session error"});req.session.admin=true;res.json({ok:true});});
});
app.post("/api/admin/logout",admin,(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/admin/orders",admin,(req,res)=>res.json(db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT 300").all()));
app.patch("/api/admin/orders/:id",admin,(req,res)=>{
 const allowed=["New","Confirmed","Dispatched","Delivered","Cancelled","Return requested"];
 if(!allowed.includes(req.body.status)) return res.status(400).json({error:"Invalid status"});
 const result=db.prepare("UPDATE orders SET status=? WHERE id=?").run(req.body.status,Number(req.params.id));
 res.json({ok:result.changes>0});
});
app.post("/api/admin/products",admin,(req,res)=>{
 const {name,category,price,image="",description=""}=req.body||{};
 if(!name?.trim()||!category?.trim()||!Number.isInteger(Number(price))||Number(price)<1)
  return res.status(400).json({error:"Name, category and valid price are required."});
 const r=db.prepare("INSERT INTO products(name,category,price,image,description) VALUES(?,?,?,?,?)")
  .run(name.trim(),category.trim(),Number(price),String(image),String(description));
 res.status(201).json({id:r.lastInsertRowid});
});
app.patch("/api/admin/products/:id",admin,(req,res)=>{
 const {name,category,price,image="",description="",active=true}=req.body||{};
 if(!name?.trim()||!category?.trim()||!Number.isInteger(Number(price))||Number(price)<1)
  return res.status(400).json({error:"Name, category and valid price are required."});
 db.prepare("UPDATE products SET name=?,category=?,price=?,image=?,description=?,active=? WHERE id=?")
 .run(name.trim(),category.trim(),Number(price),String(image),String(description),active?1:0,Number(req.params.id));
 res.json({ok:true});
});
app.get("/api/admin/products",admin,(req,res)=>res.json(db.prepare("SELECT * FROM products ORDER BY id DESC").all()));
const port=Number(process.env.PORT||3000);
app.listen(port,()=>console.log(`RJ FASHIONOHOLIC listening on ${port}`));
