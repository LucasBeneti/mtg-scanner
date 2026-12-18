// Dynamic app config layered on top of app.json (see docs/release.md).
// APP_VARIANT lets each build profile install side by side on the same device:
//   development -> MTG Scanner (Dev),     com.mtgscanner.app.dev,     scheme mtgscanner-dev
//   preview     -> MTG Scanner (Preview), com.mtgscanner.app.preview, scheme mtgscanner-preview
//   unset       -> MTG Scanner,           com.mtgscanner.app,         scheme mtgscanner (production)
// Only android.package changes per variant; ios.bundleIdentifier stays the same for now.
module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT;

  if (variant !== 'development' && variant !== 'preview') {
    return config;
  }

  const suffix = variant === 'development' ? 'dev' : 'preview';
  const label = variant === 'development' ? 'Dev' : 'Preview';
  const scheme = typeof config.scheme === 'string' ? config.scheme : 'mtgscanner';

  return {
    ...config,
    name: `${config.name} (${label})`,
    scheme: `${scheme}-${suffix}`,
    android: {
      ...config.android,
      package: `${config.android.package}.${suffix}`,
    },
  };
};
