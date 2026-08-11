const handlebars = require("handlebars");
const path = require("path");
const fs = require("fs");
const uglify = require("uglify-js");
const CleanCSS = require("clean-css");

var concat = require("concat-files");
/**
 * inFile - string
 * outFile - string
 * data - object for handlebars
 */
function saveHandlebarsToHtml(inFile, outFile, data) {
  const source = fs.readFileSync(inFile, "utf8");
  const template = handlebars.compile(source, { strict: true });
  ensureDirectoryExistence(outFile);
  fs.writeFileSync(outFile, template(data), {});
}

function folderForPage(page) {
  return page.file === "index.hbs" ? "" : page.file.replace(".hbs", "");
}

module.exports.buildSiteFromJson = function buildSiteFromJson(json, src, dest) {
  var store = JSON.parse(json);
  if (!store.site) {
    throw new Error("Site property must be in file.");
  }
  if (!store.pages && Array.isArray(store.pages)) {
    throw new Error("Site pages must be an array");
  }
  store.site.staticRandom = Math.floor(Math.random() * Math.floor(1000000000));
  let partials = [];
  store.partials.forEach((partial) => {
    const partialName = partial.split(".")[0];
    partials.push({ name: partialName, path: `${src}/partials/${partial}` });
  });
  registerPartials(partials);
  store.pages.forEach((page) => {
    const folder = folderForPage(page);
    // Canonical, absolute, trailing-slash URL for this specific page (used for
    // <link rel="canonical">, og:url, twitter:url and JSON-LD) so every page
    // declares its own identity instead of all pages pointing at the site root.
    const pageUrl = folder ? `${store.site.url}/${folder}/` : `${store.site.url}/`;
    const pageKeyValue = Object.assign({}, store.site, page, { pageUrl });
    let saveToPath = `${dest}/${folder}/index.html`;
    if (page.file === "index.hbs") {
      saveToPath = `${dest}/index.html`;
    }
    saveHandlebarsToHtml(`${src}/${page.file}`, saveToPath, pageKeyValue);
  });

  const today = new Date().toISOString().slice(0, 10);
  let siteMap = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`;
  store.pages.forEach((page) => {
    const folder = folderForPage(page);
    let priority = 0.8;
    let changefreq = "monthly";
    if (page.file === "index.hbs") {
      priority = 1.0;
      changefreq = "weekly";
    }
    const loc = folder ? `${store.site.url}/${folder}/` : `${store.site.url}/`;
    siteMap += `<url><loc>${loc}</loc><lastmod>${today}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;
  });
  siteMap += "</urlset>";
  fs.writeFileSync(`${dest}/sitemap.xml`, siteMap);

  const robotsTxt = `User-agent: *
Allow: /
Content-Signal: search=yes, ai-train=no, ai-input=no
Sitemap: ${store.site.url}/sitemap.xml
`;
  fs.writeFileSync(`${dest}/robots.txt`, robotsTxt);

  let jsc = [];
  store.js.forEach((file) => {
    jsc.push(`${file}.c.js`);
    compressJs(file, `${file}.c.js`);
  });
  concat(jsc, `${dest}/js/site.js`, function (err) {
    if (err) throw err;
  });

  // Heavy, page-specific libraries (e.g. the form-builder JSONEditor used
  // only by the transfer/refill/contact forms) are bundled separately so
  // pages that don't need them don't ship the extra bytes. Cache-busting
  // uses the same `staticRandom` query string as the CSS bundle below.
  if (Array.isArray(store.extraJs)) {
    store.extraJs.forEach((file) => {
      const outName = path.basename(file).replace(/\.js$/, "");
      compressJs(file, `${dest}/js/${outName}.js`);
    });
  }

  const cssSource = store.css
    .map((file) => fs.readFileSync(file, "utf8"))
    .join("\n");
  const minifiedCss = new CleanCSS({}).minify(cssSource);
  if (minifiedCss.errors.length) {
    throw new Error(minifiedCss.errors.join("\n"));
  }
  ensureDirectoryExistence(`${dest}/css/site.css`);
  fs.writeFileSync(`${dest}/css/site.css`, minifiedCss.styles);
};

function ensureDirectoryExistence(filePath) {
  var dirname = path.dirname(filePath);
  if (fs.existsSync(dirname)) {
    return true;
  }
  ensureDirectoryExistence(dirname);
  fs.mkdirSync(dirname);
}

function registerPartials(partials) {
  partials.forEach((partial) => {
    handlebars.registerPartial(
      partial.name,
      fs.readFileSync(partial.path, "utf8")
    );
  });
}

function compressJs(inFile, outFile) {
  var result = uglify.minify(fs.readFileSync(inFile, "utf8"), {});
  fs.writeFileSync(outFile, result.code, {});
  if (result.error) {
    console.log(result.error);
  }
  //console.log(result.code); // minified output//
  //console.log(result.map);  // source map
}
