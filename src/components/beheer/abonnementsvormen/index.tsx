import React, { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { Table, type Column } from '~/components/common/Table';
import { ConfirmPopover } from '~/components/ConfirmPopover';
import type { VSAbonnementsvormInLijst } from '~/types/abonnementsvormen';
import AbonnementsvormEdit from './AbonnementsvormEdit';
import { VSSecurityTopic } from '~/types/securityprofile';
import { getRights } from '~/utils/securitycontext';
import { Button } from '~/components/common/Button';
import { IconButton, IconButtonGroup } from '~/components/common/IconButton';
import { PageHeader } from '~/components/common/PageHeader';
import { Badge } from '~/components/common/Badge';
import { FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi';
import { notifyError } from '~/utils/client/notifications';

type AbonnementsvormenComponentProps = {};

const AbonnementsvormenComponent: React.FC<AbonnementsvormenComponentProps> = () => {
  const { data: session } = useSession();
  const [abonnementsvormen, setAbonnementsvormen] = useState<VSAbonnementsvormInLijst[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentID, setCurrentID] = useState<number | 'new' | undefined>(undefined);
  const [deleteAnchorEl, setDeleteAnchorEl] = useState<HTMLElement | null>(null);
  const [itemToDelete, setItemToDelete] = useState<number | null>(null);

  const rights = getRights(session?.user?.securityProfile ?? null, VSSecurityTopic.abonnementsvormen_beheerrecht);
  const canRead = rights.read;
  const canCreate = rights.create;
  const canUpdate = rights.update;
  const canDelete = rights.delete;
  const canToggle = rights.update;

  const fetchAbonnementsvormen = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await fetch('/api/protected/abonnementsvormen');
      const result = await response.json();
      
      if (result.error) {
        throw new Error(result.error);
      }
      
      setAbonnementsvormen(result.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fout bij het laden van abonnementsvormen');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!canRead) {
      setIsLoading(false);
      return;
    }
    fetchAbonnementsvormen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRead]);

  const handleEdit = (id: number | 'new') => {
    if (id === 'new' && !canCreate) {
      return;
    }
    if (id !== 'new' && !canUpdate) {
      return;
    }
    setCurrentID(id);
  };

  const handleToggleActive = async (id: number) => {
    if (!canToggle) {
      return;
    }
    try {
      const item = abonnementsvormen.find(av => av.ID === id);
      if (!item) return;

      const response = await fetch(`/api/protected/abonnementsvormen/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ isActief: !item.isActief }),
      });

      if (!response.ok) {
        throw new Error('Failed to toggle status');
      }

      fetchAbonnementsvormen();
    } catch (err) {
      console.error('Error toggling status:', err);
      notifyError('Er is een fout opgetreden bij het wijzigen van de status.');
    }
  };

  const handleDeleteClick = (e: React.MouseEvent<HTMLElement>, id: number) => {
    if (!canDelete) {
      return;
    }
    setDeleteAnchorEl(e.currentTarget);
    setItemToDelete(id);
  };

  const handleDeleteCancel = () => {
    setDeleteAnchorEl(null);
    setItemToDelete(null);
  };

  const handleDeleteConfirm = async () => {
    if (!canDelete) {
      return;
    }
    if (!itemToDelete) return;

    try {
      const response = await fetch(`/api/protected/abonnementsvormen/${itemToDelete}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'Failed to delete');
      }

      fetchAbonnementsvormen();
      setCurrentID(undefined);
    } catch (err) {
      console.error('Error deleting abonnementsvorm:', err);
      notifyError(err instanceof Error ? err.message : 'Er is een fout opgetreden bij het verwijderen.');
    } finally {
      setDeleteAnchorEl(null);
      setItemToDelete(null);
    }
  };

  const handleCloseEdit = (success: boolean) => {
    setCurrentID(undefined);
    if (success) {
      fetchAbonnementsvormen();
    }
  };

  const formatPrice = (price: number | null): string => {
    if (price === null) return '-';
    return `€ ${price.toFixed(2).replace('.', ',')}`;
  };

  const renderOverview = () => {
    if (isLoading) {
      return <LoadingSpinner message="Abonnementsvormen laden" />;
    }

    if (error) {
      return <div className="text-red-500">Error: {error}</div>;
    }

    return (
      <div>
        <PageHeader
          title="Abonnementsvormen"
          actions={
            canCreate && (
              <Button icon={FiPlus} onClick={() => handleEdit('new')}>
                Nieuwe abonnementsvorm
              </Button>
            )
          }
        />

        <Table 
          columns={(function buildColumns() {
            const cols: Column<VSAbonnementsvormInLijst>[] = [
              {
                header: 'Naam',
                accessor: (item: VSAbonnementsvormInLijst) => (
                  <span className={!item.isActief ? 'text-gray-500' : ''}>{item.naam || '-'}</span>
                )
              },
              {
                header: 'Duur',
                accessor: (item: VSAbonnementsvormInLijst) => 
                  item.tijdsduur ? `${item.tijdsduur} maanden` : '-'
              },
              {
                header: 'Prijs',
                accessor: (item: VSAbonnementsvormInLijst) => formatPrice(item.prijs)
              },
              {
                header: 'Stallingstype',
                accessor: (item: VSAbonnementsvormInLijst) => 
                  item.bikeparkTypeName || '-'
              },
            ];

            if (canUpdate || canDelete || canToggle) {
              cols.push({
                header: 'Acties',
                className: 'w-px',
                accessor: (item: VSAbonnementsvormInLijst) => (
                  <IconButtonGroup>
                    {canToggle && (
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item.ID)}
                        className="mr-1 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        title={item.isActief ? "Deactiveren" : "Activeren"}
                      >
                        {item.isActief ? (
                          <Badge color="green">Actief</Badge>
                        ) : (
                          <Badge color="red">Inactief</Badge>
                        )}
                      </button>
                    )}
                    {canUpdate && (
                      <IconButton icon={FiEdit2} label="Bewerken" onClick={() => handleEdit(item.ID)} />
                    )}
                    {canDelete && (
                      <IconButton
                        icon={FiTrash2}
                        variant="danger"
                        label={item.hasSubscriptions ? "Kan niet verwijderen: er zijn actieve abonnementen" : "Verwijderen"}
                        onClick={(e) => handleDeleteClick(e, item.ID)}
                        disabled={item.hasSubscriptions}
                      />
                    )}
                  </IconButtonGroup>
                )
              });
            }

            return cols;
          })()}
          data={abonnementsvormen}
          getRowClassName={(item) => !item.isActief ? 'opacity-50 bg-gray-100' : ''}
          className="mt-4"
        />

        {canDelete && (
          <ConfirmPopover
            open={Boolean(deleteAnchorEl)}
            anchorEl={deleteAnchorEl}
            onClose={handleDeleteCancel}
            onConfirm={handleDeleteConfirm}
            title="Abonnementsvorm verwijderen"
            message="Weet je zeker dat je deze abonnementsvorm wilt verwijderen? Dit kan niet ongedaan worden gemaakt."
            confirmText="Verwijderen"
            cancelText="Annuleren"
          />
        )}
      </div>
    );
  };

  if (!canRead) {
    return <div className="p-6 text-red-500">Je hebt geen toegang tot abonnementsvormen.</div>;
  }

  if (currentID !== undefined) {
    return (
      <AbonnementsvormEdit 
        id={currentID} 
        onClose={handleCloseEdit} 
      />
    );
  }

  return renderOverview();
};

export default AbonnementsvormenComponent;

