import type { StorybookConfig } from '@storybook/react-vite';

const config: StorybookConfig = {
  stories: ['../src/renderer/**/*.stories.tsx'],
  framework: '@storybook/react-vite',
  typescript: { reactDocgen: false },
  core: { disableTelemetry: true },
};

export default config;
