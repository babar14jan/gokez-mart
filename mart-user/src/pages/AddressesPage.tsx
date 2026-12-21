import { useEffect, useState } from 'react';
import { Check, Loader2, MapPin, PenLine, Plus, Trash2 } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import AddressForm, { type AddressCoordinates } from '../components/AddressForm';
import ConfirmDialog from '../components/ConfirmDialog';
import { useCustomerStore } from '../store/customerStore';
import { useCustomerAuthStore } from '../store/customerAuthStore';
import { useGuestAddressStore } from '../store/guestAddressStore';

export default function AddressesPage() {
  const { isLoggedIn } = useCustomerAuthStore();
  const { addresses, loadAddresses, addAddress, updateAddress, removeAddress, setDefaultAddress } = useCustomerStore();
  const guestAddress = useGuestAddressStore((s) => s.address);
  const setGuestAddress = useGuestAddressStore((s) => s.setAddress);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const displayAddresses = isLoggedIn ? addresses : (guestAddress ? [guestAddress] : []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (isLoggedIn) await loadAddresses();
      if (mounted) {
        setLoading(false);
        if (!isLoggedIn) setEditingId(useGuestAddressStore.getState().address?.id ?? 'new');
      }
    })();
    return () => { mounted = false; };
  }, [isLoggedIn, loadAddresses]);

  const editingAddress = editingId && editingId !== 'new' ? displayAddresses.find(a => a.id === editingId) ?? null : null;
  const deletingAddress = pendingDelete ? displayAddresses.find(a => a.id === pendingDelete) ?? null : null;
  const isEditing = editingId !== null;
  const singleAddress = !isLoggedIn;
  const title = isEditing ? (editingId === 'new' ? 'Add delivery address' : 'Edit delivery address') : 'Saved addresses';

  const closeEdit = () => {
    if (singleAddress) { window.history.back(); return; }
    if (displayAddresses.length === 0) window.history.back();
    else setEditingId(null);
  };

  const handleSave = async (label: string, address: string, coordinates: AddressCoordinates | null) => {
    setSaving(true); setSaveError(null);
    try {
      if (!isLoggedIn) {
        setGuestAddress(label.trim() || 'Home', address, coordinates);
        window.history.back();
        return;
      }
      const ok = editingId === 'new'
        ? await addAddress({ label, address, isDefault: addresses.length === 0, ...coordinates })
        : editingId
          ? await updateAddress(editingId, label, address, coordinates?.latitude ?? null, coordinates?.longitude ?? null)
          : true;
      if (ok === false) return;
      setEditingId(null);
    } catch (err) {
      setSaveError(err instanceof Error && err.message ? err.message : 'Could not save this address. Please try again.');
    } finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!deletingAddress) return;
    await removeAddress(deletingAddress.id);
    setPendingDelete(null);
    setEditingId(null);
  };

  return (
    <div className="min-h-full bg-[#f7f8fa] font-sans dark:bg-slate-900">
      <PageHeader title={title} onBack={() => (isEditing && !singleAddress && addresses.length > 0 ? setEditingId(null) : window.history.back())} />
      <div className="mx-auto max-w-lg px-4 py-4">
        {loading ? (
          <div className="flex items-center justify-center py-16 text-gray-500 dark:text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : isEditing ? (
          <div className="rounded-[18px] border border-cream-200 bg-white p-4 shadow-[0_2px_10px_rgba(23,32,51,0.03)] dark:border-slate-700 dark:bg-slate-800">
            {!singleAddress && editingAddress && (
              <div className="mb-4 space-y-2">
                {!editingAddress.isDefault && (
                  <button type="button" onClick={() => void setDefaultAddress(editingAddress.id)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gokez-50 py-2.5 text-sm font-semibold text-gokez-800 transition-colors hover:bg-gokez-100 dark:bg-gokez-950/20 dark:text-gokez-400">
                    <Check className="h-4 w-4" /> Set as default
                  </button>
                )}
                <button type="button" onClick={() => setPendingDelete(editingAddress.id)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-50 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 dark:bg-red-900/20 dark:text-red-400">
                  <Trash2 className="h-4 w-4" /> Delete address
                </button>
              </div>
            )}
            <AddressForm
              stored={editingAddress?.address ?? null}
              initialLabel={editingAddress?.label ?? 'Home'}
              initialCoordinates={editingAddress && editingAddress.latitude != null && editingAddress.longitude != null
                ? { latitude: editingAddress.latitude, longitude: editingAddress.longitude }
                : null}
              saving={saving}
              error={saveError}
              onSave={handleSave}
              onCancel={closeEdit}
            />
          </div>
        ) : (
          <div className="overflow-hidden rounded-[18px] border border-cream-200 bg-white shadow-[0_2px_10px_rgba(23,32,51,0.03)] dark:border-slate-700 dark:bg-slate-800">
            {displayAddresses.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <MapPin className="mx-auto mb-3 h-8 w-8 text-gray-300 dark:text-slate-600" />
                <p className="text-sm font-semibold text-gray-900 dark:text-white">No saved addresses yet</p>
                <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Add an address for faster checkout.</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-slate-700">
                {displayAddresses.map(address => (
                  <div key={address.id} className="flex items-stretch">
                    <button type="button" onClick={() => setEditingId(address.id)}
                      className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3.5 text-left hover:bg-gray-50 dark:hover:bg-slate-700/40">
                      <div className={`mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ${address.isDefault ? 'bg-gokez-50 dark:bg-gokez-950/20' : 'bg-gray-50 dark:bg-slate-700'}`}>
                        <MapPin className={`h-4 w-4 ${address.isDefault ? 'text-gokez-700' : 'text-gray-500'}`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">{address.label}</span>
                          {address.isDefault && <span className="rounded-full bg-gokez-50 px-1.5 py-0.5 text-[9px] font-bold text-gokez-800 dark:bg-gokez-950/20 dark:text-gokez-400">Default</span>}
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-gray-500 dark:text-slate-400">{address.address}</p>
                      </div>
                      <PenLine className="mt-1 h-4 w-4 flex-shrink-0 text-gray-400" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {!singleAddress && (
              <button type="button" onClick={() => { setSaveError(null); setEditingId('new'); }}
                className="flex w-full items-center gap-2.5 border-t border-gray-100 px-4 py-3.5 text-gokez-700 hover:bg-gokez-50 dark:border-slate-700 dark:text-gokez-400 dark:hover:bg-gokez-950/20">
                <Plus className="h-4 w-4" />
                <span className="text-sm font-semibold">Add new address</span>
              </button>
            )}
          </div>
        )}
      </div>

      {deletingAddress && (
        <ConfirmDialog
          title="Delete this address?"
          message={`This will remove your ${deletingAddress.label.toLowerCase()} address from saved addresses.`}
          confirmLabel="Delete address"
          cancelLabel="Keep address"
          danger
          onConfirm={handleDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}
