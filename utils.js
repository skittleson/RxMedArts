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

const schemaTypeByFile = {
  "index.hbs": "Pharmacy",
  "ourservices.hbs": "MedicalWebPage",
  "insurance.hbs": "MedicalWebPage",
  "refill.hbs": "MedicalWebPage",
  "transfer.hbs": "MedicalWebPage",
  "aboutus.hbs": "AboutPage",
  "contactus.hbs": "ContactPage",
  "resources.hbs": "CollectionPage",
  "privacy.hbs": "MedicalWebPage"
};

// Full pharmacy data shared by every page's JSON-LD, built once and reused.
function pharmacyData(site) {
  return {
    image: `${site.url}/images/logo.png`,
    logo: `${site.url}/images/logo.png`,
    telephone: site.nicePhone,
    priceRange: "$$",
    currenciesAccepted: "USD",
    paymentAccepted: "Cash, Credit Card",
    address: {
      "@type": "PostalAddress",
      streetAddress: site.address,
      addressLocality: site.city,
      addressRegion: site.region,
      postalCode: site.postalCode,
      addressCountry: "US"
    },
    geo: {
      "@type": "GeoCoordinates",
      latitude: Number(site.lat),
      longitude: Number(site.long)
    },
    openingHoursSpecification: {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      opens: "09:00",
      closes: "17:00"
    },
    sameAs: [
      "https://www.facebook.com/rxmedarts",
      "https://twitter.com/rxmedarts",
      "http://www.yelp.com/biz/medical-arts-pharmacy-la-mesa"
    ]
  };
}

// Per-page schema.org JSON-LD: a typed WebPage node, a BreadcrumbList and a
// shared Pharmacy entity referenced by @id so every page self-identifies.
function buildJsonLd(site, page, pageUrl) {
  const pharmacy = pharmacyData(site);
  const pharmacyId = `${site.url}/#pharmacy`;
  const type = schemaTypeByFile[page.file] || "WebPage";
  const node = {
    "@type": type,
    "@id": pageUrl,
    url: pageUrl,
    name: page.title || site.title,
    description: page.desc || site.desc,
    inLanguage: "en",
    isPartOf: { "@id": pharmacyId },
    about: { "@id": pharmacyId },
    breadcrumb: { "@id": `${pageUrl}#breadcrumb` }
  };
  if (type === "Pharmacy") {
    Object.assign(node, pharmacyData(site));
  }
  const breadcrumbs = [
    {
      "@type": "ListItem",
      position: 1,
      name: "Home",
      item: `${site.url}/`
    }
  ];
  if (pageUrl !== `${site.url}/`) {
    breadcrumbs.push({
      "@type": "ListItem",
      position: 2,
      name: page.title,
      item: pageUrl
    });
  }
  return JSON.stringify(
    {
      "@context": "https://schema.org",
      "@graph": [
        node,
        {
          "@type": "BreadcrumbList",
          "@id": `${pageUrl}#breadcrumb`,
          itemListElement: breadcrumbs
        },
        Object.assign(
          {
            "@type": "Pharmacy",
            "@id": pharmacyId,
            name: site.name,
            url: `${site.url}/`,
            telephone: site.nicePhone
          },
          { address: pharmacy.address }
        )
      ]
    },
    null,
    0
  );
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
    const pageKeyValue = Object.assign({}, store.site, page, {
      pageUrl,
      jsonLd: buildJsonLd(store.site, page, pageUrl)
    });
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
