import { about } from './about';
import { contact } from './contact';
import { projects } from './projects';
import { resume } from './resume';

export const content = {
  about: {
    title: 'About Me',
    html: about.paragraphs.map(p => `<p>${p}</p>`).join('\n      ')
  },
  resume: {
    title: 'Resume',
    html: `
      <div class="resume-frame">
        <iframe src="${resume.pdfPath}#toolbar=0&navpanes=0&view=FitH" title="Resume PDF"></iframe>
      </div>
      <a class="download-button" href="${resume.pdfPath}" download>
        Download PDF
      </a>
    `
  },
  projects: {
    title: 'Projects',
    html: `
      <div class="projects-grid">
        ${projects.map(project => `
        <div class="project-card ${project.splitDescription && project.image ? 'project-card--split' : ''} ${project.imageAlignment === 'right' ? 'project-card--image-right' : ''}">
          ${project.image ? `
          <div class="project-image" style="aspect-ratio: ${project.aspectRatio ?? '2 / 3'}; flex-basis: ${project.imageWidth ?? '30%'}; max-width: ${project.imageMaxWidth ?? '280px'};">
            <img src="${project.image}" alt="${project.title}" onerror="this.parentElement.innerHTML='Image placeholder'" style="transform: scale(${project.imageScale ?? 1});">
          </div>` : ''}
          <div class="project-info">
            <div class="project-header">
              <h3 class="project-title">${project.title}</h3>
              ${project.githubUrl ? `<a href="${project.githubUrl}" target="_blank" rel="noopener noreferrer" class="github-link">GitHub →</a>` : ''}
            </div>
            ${project.splitDescription
              ? `${project.description.slice(0, 1).map(paragraph => `<p class=\"project-description\">${paragraph}</p>`).join('')}`
              : project.description.map(paragraph => `<p class=\"project-description\">${paragraph}</p>`).join('')}
          </div>
          ${project.splitDescription
            ? `<div class=\"project-desc-rest\">${project.description.slice(1).map(paragraph => `<p class=\"project-description\">${paragraph}</p>`).join('')}</div>`
            : ''}
        </div>`).join('\n\n        ')}
      </div>
    `
  },
  contact: {
    title: 'Contact',
    html: `
      <p><strong>Email:</strong> ${contact.email}</p>
      <p><strong>GitHub:</strong> ${contact.github}</p>
      <p><strong>LinkedIn:</strong> ${contact.linkedin}</p>
      <p>${contact.message}</p>
    `
  }
};
