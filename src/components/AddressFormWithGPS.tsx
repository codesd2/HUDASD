import { LocateFixed, Loader2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, formatINR } from '../lib/api';
import { CityRate } from '../types';

interface AddressFormWithGPSProps {
  cityRates: CityRate[];
  defaultName?: string;
  defaultPhone?: string;
  onSave: (address: {
    label: string;
    full_name: string;
    phone: string;
    street: string;
    city: string;
    state: string;
    postal_code: string;
    lat: number | null;
    lng: number | null;
    is_default: boolean;
  }) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
}

export function AddressFormWithGPS({
  cityRates,
  defaultName = '',
  defaultPhone = '',
  onSave,
  onCancel,
  submitLabel = 'Save Address',
}: AddressFormWithGPSProps) {
  const [label, setLabel] = useState('Home');
  const [fullName, setFullName] = useState(defaultName);
  const [phone, setPhone] = useState(defaultPhone);
  const [street, setStreet] = useState('');
  const [city, setCity] = useState(cityRates[0]?.city || 'Mumbai');
  const [state, setState] = useState(cityRates[0]?.state || 'Maharashtra');
  const [postalCode, setPostalCode] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [isDefault, setIsDefault] = useState(true);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleCitySelect = (selectedCity: string) => {
    setCity(selectedCity);
    const matched = cityRates.find((r) => r.city.toLowerCase() === selectedCity.toLowerCase());
    if (matched && matched.state !== 'All India') {
      setState(matched.state);
    }
  };

  const handleUseGPS = () => {
    if (!navigator.geolocation) {
      setError('GPS geolocation is not supported by this browser.');
      return;
    }
    setError('');
    setGpsLoading(true);
    setGpsStatus('Fetching GPS coordinates...');

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const curLat = position.coords.latitude;
        const curLng = position.coords.longitude;
        setLat(curLat);
        setLng(curLng);
        try {
          const geo = await api.reverseGeocode(curLat, curLng);
          if (geo.street) setStreet(geo.street);
          if (geo.city) {
            setCity(geo.city);
            const matched = cityRates.find((r) => r.city.toLowerCase() === geo.city.toLowerCase());
            if (matched && matched.state !== 'All India') {
              setState(matched.state);
            }
          }
          if (geo.state) setState(geo.state);
          if (geo.postalCode) setPostalCode(geo.postalCode);
          setGpsStatus(`Location pinned (${curLat.toFixed(4)}, ${curLng.toFixed(4)})`);
        } catch {
          setGpsStatus(`Coordinates captured (${curLat.toFixed(4)}, ${curLng.toFixed(4)}). Please verify street.`);
        } finally {
          setGpsLoading(false);
        }
      },
      (geoErr) => {
        setGpsLoading(false);
        setGpsStatus('');
        setError(
          geoErr.code === geoErr.PERMISSION_DENIED
            ? 'Location permission was denied. Please allow GPS access or type your address manually.'
            : 'Unable to retrieve current GPS location. Please enter your address manually.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim() || !phone.trim() || !street.trim() || !city.trim() || !state.trim() || !postalCode.trim()) {
      setError('Please complete all required address fields.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        label: label.trim() || 'Home',
        full_name: fullName.trim(),
        phone: phone.trim(),
        street: street.trim(),
        city: city.trim(),
        state: state.trim(),
        postal_code: postalCode.trim(),
        lat,
        lng,
        is_default: isDefault,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save address.');
    } finally {
      setSaving(false);
    }
  };

  const activeCityRate =
    cityRates.find((r) => r.city.toLowerCase() === city.trim().toLowerCase()) ||
    cityRates.find((r) => r.city.toLowerCase().includes('standard'));

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#EDF6F9] border border-[#D2E4E8]">
        <div>
          <p className="text-xs font-semibold text-[#0F292E]">Pin Current Location Automatically</p>
          <p className="text-xs text-[#466369]">
            {gpsStatus || 'Fill street, city, state, and PIN code in one tap using device GPS.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleUseGPS}
          disabled={gpsLoading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#006D77] text-white text-xs font-semibold hover:bg-[#00575F] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
        >
          {gpsLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <LocateFixed className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{gpsLoading ? 'Locating...' : 'Use Current GPS Location'}</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#0F292E] mb-1">Address Label</label>
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm"
          >
            <option value="Home">Home</option>
            <option value="Office">Office</option>
            <option value="Studio">Studio</option>
            <option value="Family">Family</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#0F292E] mb-1">Recipient Name</label>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full name"
            className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#0F292E] mb-1">Phone Number</label>
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98XXXXXXXX"
            className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#0F292E] mb-1">Street Address &amp; Landmark</label>
        <input
          type="text"
          required
          value={street}
          onChange={(e) => setStreet(e.target.value)}
          placeholder="Flat / House No., Building, Street, Locality"
          className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#0F292E] mb-1">City</label>
          <input
            type="text"
            list="city-rate-suggestions"
            required
            value={city}
            onChange={(e) => handleCitySelect(e.target.value)}
            placeholder="e.g. Mumbai"
            className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm"
          />
          <datalist id="city-rate-suggestions">
            {cityRates
              .filter((r) => !r.city.toLowerCase().includes('standard'))
              .map((r) => (
                <option key={r.id} value={r.city} />
              ))}
          </datalist>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#0F292E] mb-1">State</label>
          <input
            type="text"
            required
            value={state}
            onChange={(e) => setState(e.target.value)}
            placeholder="State"
            className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#0F292E] mb-1">PIN Code</label>
          <input
            type="text"
            required
            value={postalCode}
            onChange={(e) => setPostalCode(e.target.value)}
            placeholder="e.g. 400050"
            className="w-full px-3 py-2.5 rounded-lg bg-white border border-[#D2E4E8] text-sm font-mono tabular-nums"
          />
        </div>
      </div>

      {activeCityRate && (
        <p className="text-xs text-[#006D77]">
          Delivery rate for <strong>{activeCityRate.city}</strong>: {formatINR(activeCityRate.delivery_fee)} (Free above{' '}
          {formatINR(activeCityRate.free_above)} · ETA {activeCityRate.eta_days})
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <label className="inline-flex items-center gap-2 text-xs text-[#0F292E] cursor-pointer">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            className="rounded border-[#D2E4E8] accent-[#006D77] w-4 h-4"
          />
          <span>Set as default delivery address</span>
        </label>

        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 min-h-[42px] rounded-lg border border-[#D2E4E8] text-xs font-semibold text-[#0F292E] hover:bg-[#EDF6F9] cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 min-h-[42px] rounded-lg bg-[#006D77] text-white text-xs sm:text-sm font-semibold hover:bg-[#00575F] disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving...' : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
