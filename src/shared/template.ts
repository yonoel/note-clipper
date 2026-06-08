import { escapeYamlString, sanitizeFileName } from './sanitize';

export interface TemplateVariables {
  title: string;
  date: string;
  domain: string;
  url: string;
}

export function renderTemplate(template: string, variables: TemplateVariables): string {
  return template.replace(/\{\{(title|date|domain|url)\}\}/g, (_, key: keyof TemplateVariables) => variables[key]);
}

export function renderFilenameTemplate(template: string, variables: TemplateVariables): string {
  const rendered = sanitizeFileName(renderTemplate(template, variables));
  return rendered.toLowerCase().endsWith('.md') ? rendered : `${rendered}.md`;
}

export function renderFrontmatterValue(value: string): string {
  return escapeYamlString(value);
}
