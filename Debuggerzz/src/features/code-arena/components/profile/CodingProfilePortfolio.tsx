import Link from 'next/link';
import {
  Award,
  BadgeCheck,
  BriefcaseBusiness,
  Code2,
  ExternalLink,
  FileBadge,
  GraduationCap,
  Link2,
  Sparkles,
} from 'lucide-react';
import type { ExternalCertificate, Qualification, WorkExperience } from '@/types/database';
import { buildProfileLinks, safeExternalUrl, type ExternalAccountLike } from '../../lib/profileLinks';
import PlatformBrandIcon from './PlatformBrandIcon';

interface CodingProfilePortfolioProps {
  profile: {
    id: string;
    linkedin_url?: string | null;
    social_links?: Record<string, string> | null;
    skills?: string[] | null;
    interests?: string[] | null;
    qualifications?: Qualification[] | null;
    work_experience?: WorkExperience[] | null;
    external_certificates?: ExternalCertificate[] | null;
    professional_details?: Record<string, string | number | null> | null;
  };
  externalAccounts?: ExternalAccountLike[] | null;
  isOwnProfile: boolean;
}

function EmptyState({ children, isOwnProfile }: { children: string; isOwnProfile: boolean }) {
  return (
    <p className="coding-portfolio-empty">
      {children}
      {isOwnProfile && (
        <>
          {' '}
          <Link href="/profile">Add details in Profile Settings</Link>.
        </>
      )}
    </p>
  );
}

export default function CodingProfilePortfolio({
  profile,
  externalAccounts,
  isOwnProfile,
}: CodingProfilePortfolioProps) {
  const links = buildProfileLinks({
    linkedin_url: profile.linkedin_url,
    social_links: profile.social_links,
    externalAccounts,
  });

  const skills = (profile.skills || []).map((value) => value.trim()).filter(Boolean);
  const interests = (profile.interests || []).map((value) => value.trim()).filter(Boolean);
  const qualifications = profile.qualifications || [];
  const certificates = profile.external_certificates || [];
  const work = profile.work_experience || [];
  const professional = profile.professional_details || {};

  return (
    <section className="coding-portfolio" aria-label="Developer portfolio">
      <section className="coding-portfolio-card" aria-labelledby="coding-social-title">
        <div className="coding-portfolio-heading">
          <span className="coding-portfolio-heading-icon">
            <Link2 size={17} />
          </span>
          <div>
            <h2 id="coding-social-title">Connect</h2>
            <p>Click any platform to open profile</p>
          </div>
        </div>
        {links.length ? (
          <div className="coding-social-grid">
            {links.map(({ key, name, tone, href }) => (
              <a
                key={key}
                className="coding-social-link"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${name} profile in a new tab`}
              >
                <span className={`coding-social-icon ${`tone-${tone}`}`}>
                  <PlatformBrandIcon tone={tone} size={17} />
                </span>
                <span className="coding-social-name">{name}</span>
                <ExternalLink size={13} className="coding-social-external" aria-hidden="true" />
              </a>
            ))}
          </div>
        ) : (
          <EmptyState isOwnProfile={isOwnProfile}>No public links added yet</EmptyState>
        )}
      </section>

      <section className="coding-portfolio-card" aria-labelledby="coding-skills-title">
        <div className="coding-portfolio-heading">
          <span className="coding-portfolio-heading-icon">
            <Code2 size={17} />
          </span>
          <div>
            <h2 id="coding-skills-title">Technical Skills</h2>
            <p>Technologies and expertise</p>
          </div>
        </div>
        {skills.length ? (
          <div className="coding-chip-list">
            {skills.map((skill, index) => (
              <span className="coding-chip coding-skill-chip" key={`${skill}-${index}`}>
                {skill}
              </span>
            ))}
          </div>
        ) : (
          <EmptyState isOwnProfile={isOwnProfile}>No skills added yet</EmptyState>
        )}
      </section>

      <section className="coding-portfolio-card" aria-labelledby="coding-interests-title">
        <div className="coding-portfolio-heading">
          <span className="coding-portfolio-heading-icon">
            <Sparkles size={17} />
          </span>
          <div>
            <h2 id="coding-interests-title">Areas of Interest</h2>
            <p>Domains and topics</p>
          </div>
        </div>
        {interests.length ? (
          <div className="coding-chip-list">
            {interests.map((interest, index) => (
              <span className="coding-chip coding-interest-chip" key={`${interest}-${index}`}>
                {interest}
              </span>
            ))}
          </div>
        ) : (
          <EmptyState isOwnProfile={isOwnProfile}>No interests added yet</EmptyState>
        )}
      </section>

      <section className="coding-portfolio-card" aria-labelledby="coding-education-title">
        <div className="coding-portfolio-heading">
          <span className="coding-portfolio-heading-icon">
            <GraduationCap size={18} />
          </span>
          <div>
            <h2 id="coding-education-title">Education</h2>
            <p>Qualifications and academic background</p>
          </div>
        </div>
        {qualifications.length ? (
          <div className="coding-timeline">
            {qualifications.map((item) => (
              <article className="coding-timeline-item" key={item.id}>
                <span className="coding-timeline-marker" />
                <div className="coding-timeline-content">
                  <h3>{item.degree}</h3>
                  <p className="coding-timeline-primary">{item.institution}</p>
                  <div className="coding-detail-row">
                    {item.fieldOfStudy && <span>{item.fieldOfStudy}</span>}
                    {item.year && <span>{item.year}</span>}
                    {item.grade && <span>{item.grade}</span>}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState isOwnProfile={isOwnProfile}>No qualifications added yet</EmptyState>
        )}
      </section>

      <section className="coding-portfolio-card" aria-labelledby="coding-certifications-title">
        <div className="coding-portfolio-heading">
          <span className="coding-portfolio-heading-icon">
            <Award size={18} />
          </span>
          <div>
            <h2 id="coding-certifications-title">Certifications</h2>
            <p>Credentials and achievements</p>
          </div>
        </div>
        {certificates.length ? (
          <div className="coding-certificate-grid">
            {certificates.map((certificate) => {
              const verificationUrl = safeExternalUrl(certificate.credentialUrl);
              const previewUrl = safeExternalUrl(certificate.fileUrl);
              return (
                <article className="coding-certificate-card" key={certificate.id}>
                  <span className="coding-certificate-mark">
                    <FileBadge size={20} />
                  </span>
                  <div className="coding-certificate-copy">
                    <h3>{certificate.title}</h3>
                    <p>{certificate.issuer}</p>
                    {certificate.date && (
                      <span className="coding-certificate-meta">Issued {certificate.date}</span>
                    )}
                    {certificate.credentialId && (
                      <span className="coding-certificate-meta">
                        Credential ID: {certificate.credentialId}
                      </span>
                    )}
                    <div className="coding-certificate-actions">
                      {verificationUrl && (
                        <a href={verificationUrl} target="_blank" rel="noopener noreferrer">
                          Verify <ExternalLink size={13} />
                        </a>
                      )}
                      {previewUrl && (
                        <a href={previewUrl} target="_blank" rel="noopener noreferrer">
                          View certificate <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                  </div>
                  {verificationUrl && (
                    <BadgeCheck
                      size={17}
                      className="coding-certificate-verified"
                      aria-label="Verification link available"
                    />
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState isOwnProfile={isOwnProfile}>No certifications added yet</EmptyState>
        )}
      </section>

      <section className="coding-portfolio-card" aria-labelledby="coding-experience-title">
        <div className="coding-portfolio-heading">
          <span className="coding-portfolio-heading-icon">
            <BriefcaseBusiness size={17} />
          </span>
          <div>
            <h2 id="coding-experience-title">Experience</h2>
            <p>Professional background</p>
          </div>
        </div>
        {work.length ||
        professional.experience_years ||
        professional.phd_details ||
        professional.mtech_details ||
        professional.btech_details ? (
          <div className="coding-experience-list">
            {professional.experience_years && (
              <p className="coding-experience-summary">
                {professional.experience_years} years of experience
              </p>
            )}
            {work.map((item) => (
              <article className="coding-experience-item" key={item.id}>
                <h3>{item.title}</h3>
                <p className="coding-timeline-primary">{item.company}</p>
                <span className="coding-certificate-meta">
                  {item.startDate}
                  {item.startDate && (item.endDate || item.current) ? ' · ' : ''}
                  {item.current ? 'Present' : item.endDate}
                </span>
                {item.description && (
                  <p className="coding-experience-description">{item.description}</p>
                )}
              </article>
            ))}
            {[professional.phd_details, professional.mtech_details, professional.btech_details]
              .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
              .map((value, index) => (
                <p className="coding-experience-summary" key={`${value}-${index}`}>
                  {value}
                </p>
              ))}
          </div>
        ) : (
          <EmptyState isOwnProfile={isOwnProfile}>No professional experience added yet</EmptyState>
        )}
      </section>
    </section>
  );
}

