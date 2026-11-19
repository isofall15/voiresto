import type { ReactNode } from 'react';
import { Logo, type LogoSize, type LogoVariant } from '@/components/brand/Logo';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { FieldError } from '@/components/ui/FieldError';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { iconData, type IconName } from '@/components/ui/icon-data';
import { Input } from '@/components/ui/Input';
import { OtpInput } from '@/components/ui/OtpInput';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { Textarea } from '@/components/ui/Textarea';
import {
  content,
  goldScale,
  greenScale,
  neutralTokens,
  radiusSamples,
  semanticTokens,
  textSizes,
  type Swatch,
} from '../content';
import { ModalDemo } from './ModalDemo';

const iconNames = Object.keys(iconData) as IconName[];

const logoVariants: readonly { variant: LogoVariant; label: string; dark?: boolean }[] = [
  { variant: 'full', label: content.logo.full },
  { variant: 'icon', label: content.logo.icon },
  { variant: 'horizontal', label: content.logo.horizontal },
  { variant: 'white', label: content.logo.white, dark: true },
];

const logoSizes: readonly LogoSize[] = ['sm', 'md', 'lg', 'xl'];

type SectionProps = { id: string; title: string; intro?: string; children: ReactNode };

/** Section de la page : titre de niveau 2, introduction facultative, contenu. */
function Section({ id, title, intro, children }: SectionProps) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t border-line pt-8">
      <Heading level={2} id={id}>
        {title}
      </Heading>
      {intro ? <Text>{intro}</Text> : null}
      {children}
    </section>
  );
}

/** Grille d'échantillons de couleur : un carré de la couleur et le nom du jeton. */
function SwatchGroup({ title, swatches }: { title: string; swatches: readonly Swatch[] }) {
  return (
    <div className="flex flex-col gap-3">
      <Heading level={3}>{title}</Heading>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {swatches.map(({ name, className }) => (
          <li key={name} className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`size-12 shrink-0 rounded-lg border border-line ${className}`}
            />
            <Text as="span" tone="muted">
              {name}
            </Text>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Page de démonstration du design system : palette, typographie, rayons, composants, pictogrammes
 * et logo. Composant serveur sans état : seule la fenêtre modale est interactive (ModalDemo).
 */
export function DesignSystemShowcase() {
  const {
    palette,
    typography,
    radii,
    buttons,
    fields,
    feedback,
    cards,
    icons,
    modal,
    logo,
    layout,
  } = content;

  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <Heading level={1}>{content.pageTitle}</Heading>
          <Text>{content.pageIntro}</Text>
        </header>

        <Section id="ds-palette" title={palette.title} intro={palette.intro}>
          <SwatchGroup title={palette.green} swatches={greenScale} />
          <SwatchGroup title={palette.gold} swatches={goldScale} />
          <SwatchGroup title={palette.neutral} swatches={neutralTokens} />
          <SwatchGroup title={palette.semantic} swatches={semanticTokens} />
        </Section>

        <Section id="ds-typography" title={typography.title} intro={typography.intro}>
          <div className="flex flex-col gap-3">
            <Heading level={1} as="h3">
              {typography.h1}
            </Heading>
            <Heading level={2} as="h3">
              {typography.h2}
            </Heading>
            <Heading level={3}>{typography.h3}</Heading>
            <Text>{typography.body}</Text>
            <Text tone="muted">{typography.muted}</Text>
            <Text className="font-normal">{typography.regular}</Text>
            <Text className="font-bold">{typography.bold}</Text>
          </div>
          <Heading level={3}>{typography.scale}</Heading>
          <ul className="flex flex-col gap-3">
            {textSizes.map(({ className, size, usage }) => {
              const caption = `${className} · ${size}`;
              return (
                <li key={className} className="flex flex-col gap-1">
                  <span className={`${className} text-ink`}>{usage}</span>
                  <Text as="span" tone="muted">
                    {caption}
                  </Text>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section id="ds-radii" title={radii.title}>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {radiusSamples.map(({ className, name, usage }) => {
              const caption = `${name} · ${usage}`;
              return (
                <li key={name} className="flex flex-col gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-16 border-2 border-green-700 bg-green-50 ${className}`}
                  />
                  <Text as="span" tone="muted">
                    {caption}
                  </Text>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-col gap-2">
            <span
              aria-hidden="true"
              className="h-16 rounded-xl border border-line bg-white shadow-sm"
            />
            <Text as="span" tone="muted">
              {radii.shadow}
            </Text>
          </div>
        </Section>

        <Section id="ds-buttons" title={buttons.title} intro={buttons.intro}>
          <div className="flex flex-wrap gap-3">
            <Button variant="primary">{buttons.primary}</Button>
            <Button variant="secondary">{buttons.secondary}</Button>
            <Button variant="outline">{buttons.outline}</Button>
            <Button variant="danger">{buttons.danger}</Button>
            <Button variant="whatsapp">{buttons.whatsapp}</Button>
            <Button disabled>{buttons.disabled}</Button>
            <Button loading loadingLabel={buttons.loadingLabel}>
              {buttons.loading}
            </Button>
            <Button icon="phone">{buttons.withIcon}</Button>
            <ButtonLink href="#ds-buttons" variant="outline">
              {buttons.link}
            </ButtonLink>
          </div>
          <Button fullWidth>{buttons.fullWidth}</Button>
        </Section>

        <Section id="ds-fields" title={fields.title} intro={fields.intro}>
          <form className="flex max-w-lg flex-col gap-4" noValidate>
            <Input label={fields.name} hint={fields.nameHint} name="name" autoComplete="off" />
            <Input
              label={fields.phone}
              error={fields.phoneError}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              defaultValue="77"
            />
            <PasswordInput
              label={fields.password}
              showLabel={fields.showPassword}
              hideLabel={fields.hidePassword}
              name="password"
              autoComplete="off"
            />
            <OtpInput label={fields.otp} hint={fields.otpHint} name="otp" />
            <Select label={fields.country} name="country" defaultValue={fields.countries[0]}>
              {fields.countries.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </Select>
            <Textarea label={fields.description} name="description" />
            <Checkbox label={fields.accept} name="accept" />
          </form>
        </Section>

        <Section id="ds-feedback" title={feedback.title} intro={feedback.intro}>
          <div className="flex flex-col gap-3">
            <Alert tone="success" title={feedback.success}>
              {feedback.successText}
            </Alert>
            <Alert tone="warning" title={feedback.warning}>
              {feedback.warningText}
            </Alert>
            <Alert tone="error" title={feedback.error}>
              {feedback.errorText}
            </Alert>
            <Alert tone="info" title={feedback.info}>
              {feedback.infoText}
            </Alert>
          </div>
          <Heading level={3}>{feedback.badges}</Heading>
          <div className="flex flex-wrap gap-3">
            <Badge tone="success">{feedback.success}</Badge>
            <Badge tone="warning">{feedback.warning}</Badge>
            <Badge tone="error">{feedback.error}</Badge>
            <Badge tone="info">{feedback.info}</Badge>
            <Badge tone="sponsored">{feedback.sponsored}</Badge>
          </div>
          <FieldError>{fields.phoneError}</FieldError>
          <div className="flex items-center gap-4">
            <Spinner label={feedback.spinner} size="lg" />
            <div className="flex w-full max-w-xs flex-col gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        </Section>

        <Section id="ds-cards" title={cards.title} intro={cards.intro}>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
            <li>
              <Card as="article">
                <AppImage
                  src="/icons/icon-512.png"
                  alt={cards.alt}
                  ratio="card"
                  rounded="none"
                  sizes="(min-width: 768px) 33vw, 100vw"
                />
                <CardBody>
                  <Heading level={3}>{cards.restaurantName}</Heading>
                  <Text tone="muted">{cards.restaurantInfo}</Text>
                  <Badge tone="sponsored">{feedback.sponsored}</Badge>
                </CardBody>
              </Card>
            </li>
            <li className="flex flex-col gap-2">
              <AppImage
                src="/icons/icon-512.png"
                alt={cards.alt}
                ratio="dish"
                sizes="(min-width: 768px) 33vw, 100vw"
              />
              <Text as="span" tone="muted">
                {cards.dish}
              </Text>
            </li>
            <li className="flex flex-col gap-2 sm:col-span-2 md:col-span-1">
              <AppImage
                src="/icons/icon-512.png"
                alt={cards.alt}
                ratio="banner"
                sizes="(min-width: 768px) 33vw, 100vw"
              />
              <Text as="span" tone="muted">
                {cards.banner}
              </Text>
            </li>
          </ul>
        </Section>

        <Section id="ds-icons" title={icons.title} intro={icons.intro}>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
            {iconNames.map((name) => (
              <li
                key={name}
                className="flex flex-col items-center gap-2 rounded-lg border border-line p-3"
              >
                <Icon name={name} size="xl" className="text-green-700" />
                <Text as="span" tone="muted">
                  {name}
                </Text>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="ds-modal" title={modal.title} intro={modal.intro}>
          <div>
            <ModalDemo openLabel={modal.open} title={modal.heading} closeLabel={modal.close}>
              <Text>{modal.body}</Text>
            </ModalDemo>
          </div>
        </Section>

        <Section id="ds-logo" title={logo.title} intro={logo.intro}>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {logoVariants.map(({ variant, label, dark }) => (
              <li key={variant} className="flex flex-col gap-2">
                <div
                  className={`flex min-h-40 items-center justify-center rounded-xl border border-line p-4 ${
                    dark ? 'bg-green-900' : 'bg-white'
                  }`}
                >
                  <Logo variant={variant} size={variant === 'full' ? 'xl' : 'lg'} />
                </div>
                <Text as="span" tone="muted">
                  {label}
                </Text>
              </li>
            ))}
          </ul>
          <Heading level={3}>{logo.sizes}</Heading>
          <div className="flex flex-wrap items-end gap-6">
            {logoSizes.map((size) => (
              <Logo key={size} variant="icon" size={size} />
            ))}
          </div>
        </Section>

        <Section id="ds-layout" title={layout.title}>
          <Alert tone="info">{layout.intro}</Alert>
        </Section>
      </Container>
    </main>
  );
}
