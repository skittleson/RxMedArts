// JSONEditor is only loaded on the transfer/refill/contact form pages
// (see site.json "extraJs"); guard so this shared bundle doesn't throw on
// every other page.
if (typeof JSONEditor !== "undefined") {
  JSONEditor.defaults.options.theme = "bootstrap3";
  JSONEditor.defaults.iconlib = 'fontawesome4';
  JSONEditor.defaults.options.disable_collapse = true;
  JSONEditor.defaults.options.disable_edit_json = true;
  JSONEditor.defaults.options.disable_properties = true;
  JSONEditor.defaults.options.disable_array_delete_all_rows = true;
  JSONEditor.defaults.options.prompt_before_delete = false;
}


// GA4 custom events. gtag is defined by the snippet in footer.hbs, which
// loads after this bundle, so guard: events only ever fire from user
// interaction, by which time gtag exists, but a defensive check costs nothing.
function trackGaEvent(eventName, params) {
  if (typeof gtag === "function") {
    gtag("event", eventName, params || {});
  }
}

// The phone number is the site's most likely conversion (GA shows /contactus
// with a ~3s stay: people glance at the number and dial). GA4's enhanced
// measurement outbound-click tracking is off, so track tel: link clicks with
// one delegated listener for the whole document.
document.addEventListener("click", function (e) {
  var link = e.target && e.target.closest ? e.target.closest('a[href^="tel:"]') : null;
  if (link) {
    trackGaEvent("phone_call_click", { page_path: location.pathname });
  }
});

// Note: deliberately NOT named `postMessage` -- a global function with that
// name overwrites window.postMessage, breaking cross-frame messaging used
// internally by the Google Translate widget and reCAPTCHA iframes (this was
// the source of stray "[object MessagePort]/form" 404/405 console errors).
function submitFormRequest(requestModel, endpoint) {
  return fetch(endpoint + "/form", {
    method: "POST",
    mode: "no-cors",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestModel)
  });
}

function initEditorFormRequest(
  editor,
  btnElementId,
  editorElementId,
  thankYouElementId,
  spinnerElementId,
  endpoint,
  formName,
  siteKey
) {
  // JSONEditor's bootstrap3 theme renders a visible <label class="control-label">
  // next to each input/select/textarea, but never links them via id/for, so
  // screen readers announce the fields as unlabeled. Assign a stable id to
  // each field and point its sibling label at it. Re-run on every "change"
  // (cheap: skips fields that already have an id) since array rows like
  // "Prescriptions" add new fields dynamically after the initial render.
  var labelLinkCounter = 0;
  function linkJsonEditorLabels(root) {
    root.querySelectorAll(".form-group").forEach(function (group) {
      var field = group.querySelector("input, select, textarea");
      var label = group.querySelector("label.control-label");
      if (!field || !label || field.id) {
        return;
      }
      field.id = "jsonEditorField" + labelLinkCounter++;
      label.htmlFor = field.id;
    });
  }

  // JSONEditor hardcodes its object/array section titles as <h3>, which lands
  // directly under the page <h1> with no <h2> in between -- an invalid heading
  // order (axe: heading-order). These aren't real document headings, just
  // visual group labels, so neutralize their heading semantics with
  // role="presentation" while keeping the bold styling.
  function neutralizeEditorHeadings(root) {
    root.querySelectorAll("h3:not([role])").forEach(function (h) {
      h.setAttribute("role", "presentation");
    });
  }

  var editorRoot = document.querySelector(editorElementId);
  linkJsonEditorLabels(editorRoot);
  neutralizeEditorHeadings(editorRoot);
  editor.on("ready", function () {
    linkJsonEditorLabels(editorRoot);
    neutralizeEditorHeadings(editorRoot);
  });

  window.gToken = "";
  grecaptcha.ready(function() {
    grecaptcha.execute(siteKey, { action: formName }).then(
      function(token) {
        window.gToken = token;
      },
      function(error) {
        console.log(error);
      }
    );
  });
  editor.on("change", function() {
    editor.validate();
    linkJsonEditorLabels(editorRoot);
    neutralizeEditorHeadings(editorRoot);
  });
  document.querySelector(btnElementId).addEventListener("click", function() {
    var errors = editor.validate();
    if (errors.length) {
      alert("There was an error with the form. All fields are required.");
    } else {
      editor.disable();
      document.querySelector(btnElementId).disable = true;
      document.querySelector(editorElementId).style.display = "none";
      document.querySelector(spinnerElementId).style.display = "block";
      var form = editor.getValue();
      form.form = formName;
      form.clientSubmissionDate = Date.now();
      form.token = window.gToken;
      submitFormRequest(form, endpoint)
        .then(function() {
          trackGaEvent("form_submit", { form_id: formName });
          document.querySelector(thankYouElementId).style.display = "block";
          editor.destroy();
        })
        .catch(function(error) {
          trackGaEvent("form_submit_error", { form_id: formName });
          editor.enable();
          document.querySelector(editorElementId).style.display = "block";
          alert(
            "There was an error submitting this form. Please call us instead. " +
              error
          );
        })
        .finally(function() {
          document.querySelector(spinnerElementId).style.display = "none";
          document.querySelector(btnElementId).disable = false;
        });
    }
  });
}
