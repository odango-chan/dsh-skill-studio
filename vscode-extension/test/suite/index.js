require("mocha/mocha");

mocha.setup({
  ui: "tdd",
  reporter: undefined,
});

require("./extension.test.js");

exports.run = function run() {
  return new Promise((resolve, reject) => {
    try {
      mocha.run((failures) => {
        if (failures > 0) {
          reject(new Error(`${failures} VS Code web extension test(s) failed.`));
        } else {
          resolve();
        }
      });
    } catch (error) {
      reject(error);
    }
  });
};
