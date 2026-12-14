import React, { useEffect, useState } from 'react';

import { useRouter } from 'next/router';
import { useSession } from 'next-auth/react';
import DataproviderEdit from "~/components/contact/DataproviderEdit";
import { useDataproviders } from '~/hooks/useDataproviders';
import { LoadingSpinner } from '../../common/LoadingSpinner';
import { Table } from '~/components/common/Table';
import { SearchFilter } from '~/components/common/SearchFilter';
import { VSSecurityTopic, VSCRUDRight } from '~/types/securityprofile';
import { getSecurityRights, allowNone } from '~/utils/client/security-profile-tools';
import { userHasRight } from '~/types/utils';
import { ConfirmPopover } from '~/components/ConfirmPopover';
import { IconButton, IconButtonGroup } from '~/components/common/IconButton';
import { Button } from '~/components/common/Button';
import { PageHeader } from '~/components/common/PageHeader';
import { FiArchive, FiArrowLeft, FiEdit2, FiPlus, FiRotateCcw, FiTrash2 } from 'react-icons/fi';
import { notifyError } from '~/utils/client/notifications';

type DataproviderComponentProps = { 
};

const DataproviderComponent: React.FC<DataproviderComponentProps> = (props) => {
  const router = useRouter();
  const { data: session } = useSession();

  const [currentContactID, setCurrentContactID] = useState<string | undefined>(undefined);
  const [sortColumn, setSortColumn] = useState<string>("Naam");
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const {dataproviders, isLoading, error, reloadDataproviders } = useDataproviders();
  
  const [filterText, setFilterText] = useState("");
  const [archiveFilter, setArchiveFilter] = useState<"Actief" | "Verwijderd">("Actief");
  const [deleteAnchorEl, setDeleteAnchorEl] = useState<HTMLElement | null>(null);
  const [contactToDelete, setContactToDelete] = useState<string | null>(null);

  const hasFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);

  const filteredContacts = dataproviders.filter(contact => {
    const matchesText = contact.CompanyName?.toLowerCase().includes(filterText.toLowerCase());
    const matchesArchiveFilter = archiveFilter === "Actief" 
      ? contact.Status === "1" 
      : contact.Status === "0";
    return matchesText && matchesArchiveFilter;
  });

  useEffect(() => {
    // get the id from the url
    if("id" in router.query) {
      const id = router.query.id;
      if(id) {
        setCurrentContactID(id as string);
      }
    }   
  }, [router.query.id, dataproviders]);

  const handleEditContact = (id: string) => {
    setCurrentContactID(id);
  };

  const handleArchiveContact = async (id: string) => {
    try {
      const response = await fetch(`/api/protected/dataprovider/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ Status: "0" }),
      });
      if (!response.ok) {
        throw new Error('Failed to archive dataprovider');
      }

      reloadDataproviders();
    } catch (error) {
      console.error('Error archiving dataprovider:', error);
      notifyError('Er is een fout opgetreden bij het archiveren van de dataleverancier.');
    }
  };

  const handleUnarchiveContact = async (id: string) => {
    try {
      const response = await fetch(`/api/protected/dataprovider/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ Status: "1" }),
      });
      if (!response.ok) {
        throw new Error('Failed to unarchive dataprovider');
      }

      reloadDataproviders();
    } catch (error) {
      console.error('Error unarchiving dataprovider:', error);
      notifyError('Er is een fout opgetreden bij het herstellen van de dataleverancier.');
    }
  };

  const handleDeleteClick = (e: React.MouseEvent<HTMLElement>, id: string) => {
    setDeleteAnchorEl(e.currentTarget);
    setContactToDelete(id);
  };

  const handleDeleteCancel = () => {
    setDeleteAnchorEl(null);
    setContactToDelete(null);
  };

  const handleDeleteConfirm = async () => {
    if (!contactToDelete) return;

    try {
      const response = await fetch(`/api/protected/dataprovider/${contactToDelete}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        throw new Error('Failed to delete dataprovider');
      }

      reloadDataproviders();
      setCurrentContactID(undefined);
    } catch (error) {
      console.error('Error deleting dataprovider:', error);
      notifyError('Er is een fout opgetreden bij het verwijderen van de dataleverancier.');
    } finally {
      setDeleteAnchorEl(null);
      setContactToDelete(null);
    }
  };

  const handleSort = (header: string) => {
    if (sortColumn === header) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(header);
      setSortDirection('asc');
    }
  };

  const getSortedData = () => {
    const sorted = [...filteredContacts].sort((a, b) => {
      let aValue: string = '';
      let bValue: string = '';

      switch (sortColumn) {
        case 'Naam':
          aValue = a.CompanyName || '';
          bValue = b.CompanyName || '';
          break;
        case 'Naam in URL':
          aValue = a.UrlName || '';
          bValue = b.UrlName || '';
          break;
        default:
          aValue = a.CompanyName || '';
          bValue = b.CompanyName || '';
      }

      return sortDirection === 'asc' 
        ? aValue.localeCompare(bValue)
        : bValue.localeCompare(aValue);
    });

    return sorted;
  };

  const renderOverview = () => {
    if (isLoading) {
      return <LoadingSpinner />;
    }

    let rights: VSCRUDRight = getSecurityRights(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
    console.log("rights", rights);

    return (
      <div>
        <PageHeader
          title={archiveFilter === "Actief" ? "Dataleveranciers" : "Gearchiveerde dataleveranciers"}
          actions={
            <>
              {dataproviders.length > 20 && (
                <input
                  type="text"
                  placeholder="Filter op naam..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  className="px-3 py-1 border rounded-md max-w-md"
                />
              )}
              {hasFietsberaadSuperadmin && (
                archiveFilter === "Actief" ? (
                  <Button variant="secondary" icon={FiArchive} onClick={() => setArchiveFilter("Verwijderd")}>
                    Gearchiveerde dataleveranciers
                  </Button>
                ) : (
                  <Button variant="secondary" icon={FiArrowLeft} onClick={() => setArchiveFilter("Actief")}>
                    Terug naar dataleveranciers
                  </Button>
                )
              )}
              {rights.create && archiveFilter === "Actief" && (
                <Button icon={FiPlus} onClick={() => handleEditContact('new')}>
                  Nieuwe dataleverancier
                </Button>
              )}
            </>
          }
        />

        <SearchFilter
          id="dataproviderName"
          label="Data-leverancier:"
          value={filterText}
          onChange={(value) => setFilterText(value)}
        />

        <Table 
          columns={[
            {
              header: 'Naam',
              accessor: 'CompanyName'
            },
            {
              header: 'Naam in URL',
              accessor: 'UrlName'
            },
            {
              header: 'Acties',
              className: 'w-px',
              accessor: (contact) => {
                const isArchived = contact.Status === "0";
                const showArchive = !isArchived && hasFietsberaadSuperadmin;
                const showUnarchive = isArchived && hasFietsberaadSuperadmin && archiveFilter === "Verwijderd";
                const showDelete = isArchived && hasFietsberaadSuperadmin && archiveFilter === "Verwijderd";
                const showEdit = archiveFilter === "Actief";

                return (
                  <IconButtonGroup>
                    {showEdit && (
                      <IconButton icon={FiEdit2} label="Bewerken" onClick={() => handleEditContact(contact.ID)} disabled={!rights.update} />
                    )}
                    {showArchive && (
                      <IconButton icon={FiArchive} label="Archiveren" onClick={() => handleArchiveContact(contact.ID)} />
                    )}
                    {showUnarchive && (
                      <IconButton icon={FiRotateCcw} label="Herstellen" onClick={() => handleUnarchiveContact(contact.ID)} />
                    )}
                    {showDelete && (
                      <IconButton icon={FiTrash2} label="Verwijderen" variant="danger" onClick={(e) => handleDeleteClick(e, contact.ID)} />
                    )}
                  </IconButtonGroup>
                );
              }
            }
          ]}
          data={getSortedData()}
          className="mt-4 min-w-full bg-white"
          sortableColumns={["Naam", "Naam in URL"]}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={handleSort}
        />

        <ConfirmPopover
          open={Boolean(deleteAnchorEl)}
          anchorEl={deleteAnchorEl}
          onClose={handleDeleteCancel}
          onConfirm={handleDeleteConfirm}
          title="Organisatie verwijderen"
          message="Weet je zeker dat je deze organisatie wilt verwijderen? Dit kan niet ongedaan worden gemaakt."
          confirmText="Verwijderen"
          cancelText="Annuleren"
        />
      </div>
    );
  };

  const renderEdit = (isSm = false) => {
    const showDataproviderEdit = currentContactID !== undefined;

    if(!showDataproviderEdit) {
      return null;
    }

    const handleOnClose = async (confirmClose = false) => {
      if (confirmClose && (confirm('Wil je het bewerkformulier verlaten?')===false)) { 
        return;
      }
        
      if(showDataproviderEdit) {
        reloadDataproviders();
        setCurrentContactID(undefined);
      } 
    }

    if(currentContactID !== undefined) {
      if(showDataproviderEdit) {
        return (
          <DataproviderEdit 
            id={currentContactID} 
            onClose={handleOnClose} 
          />
        );
      }
    }
  };

  return (
    <div>
      {currentContactID === undefined ? renderOverview() : renderEdit()}
    </div>
  );
};

export default DataproviderComponent;
