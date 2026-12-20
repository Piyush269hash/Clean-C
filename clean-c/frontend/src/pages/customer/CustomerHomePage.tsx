import { useNavigate } from 'react-router-dom';

const landingImage = '/clean-c-landing-reference.png';

export function CustomerHomePage() {
  const navigate = useNavigate();

  return (
    <main className="clean-c-reference-page" aria-label="Clean C laundry service landing page">
      <div className="clean-c-reference-frame">
        <img
          src={landingImage}
          alt="Clean C laundry service landing page showing laundry booking, service steps and pricing"
          className="clean-c-reference-image"
        />

        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-book-header"
          onClick={() => navigate('/book')}
          aria-label="Book a laundry service"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-home"
          onClick={() => navigate('/')}
          aria-label="Go to Home"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-services"
          onClick={() => document.getElementById('clean-c-services-anchor')?.scrollIntoView({ behavior: 'smooth' })}
          aria-label="View services"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-pricing"
          onClick={() => document.getElementById('clean-c-pricing-anchor')?.scrollIntoView({ behavior: 'smooth' })}
          aria-label="View pricing"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-about"
          onClick={() => document.getElementById('clean-c-about-anchor')?.scrollIntoView({ behavior: 'smooth' })}
          aria-label="Learn about Clean C"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-contact"
          onClick={() => navigate('/support')}
          aria-label="Contact Clean C support"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-hero-book"
          onClick={() => navigate('/book')}
          aria-label="Book now"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-watch"
          onClick={() => document.getElementById('clean-c-services-anchor')?.scrollIntoView({ behavior: 'smooth' })}
          aria-label="Watch how Clean C works"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-pricing-card"
          onClick={() => navigate('/book')}
          aria-label="Book from pricing"
        />
        <button
          type="button"
          className="clean-c-hotspot clean-c-hotspot-bottom-book"
          onClick={() => navigate('/book')}
          aria-label="Book now"
        />

        <span id="clean-c-services-anchor" className="clean-c-anchor clean-c-anchor-services" />
        <span id="clean-c-pricing-anchor" className="clean-c-anchor clean-c-anchor-pricing" />
        <span id="clean-c-about-anchor" className="clean-c-anchor clean-c-anchor-about" />
      </div>
    </main>
  );
}
